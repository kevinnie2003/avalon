// 对局存档和战绩：结束的对局写进 D1；战绩接口只返回自己的东西
import { EVENTS_VERSION, RULES_VERSION, results, teamOf, type GameState, type LoggedEvent } from '../../shared/src/engine'
import type { GameRecord, GameSummary, StatsInfo } from '../../shared/src/protocol'
import type { Role, Team } from '../../shared/src/roles'
import { computeStats } from '../../shared/src/stats'
import { normalizeTypedCode, randomCode, sha256, userFromRequest } from './auth'
import type { Env } from './env'
import { fail, json, readBody } from './http'

const CLAIM_DAYS = 30

export interface FinishedGame {
  id: string
  code: string
  startedAt: number
  endedAt: number
  state: GameState
  events: LoggedEvent[]
  /** 每个座位登录的账号（没登录是 null） */
  userIds: (string | null)[]
}

/** 存一局；返回没登录的座位各自的认领码（明文只在这里出现一次） */
export async function saveGame(env: Env, g: FinishedGame): Promise<Map<number, string>> {
  const s = g.state
  if (!s.winner || !s.reason) throw new Error('game not ended')
  const won = results(s)
  const codes = new Map<number, string>()
  const seen = new Set<string>()
  const stmts = [
    env.DB.prepare('INSERT OR IGNORE INTO games (id, room_code, started_at, ended_at, player_count, config_json, winner, end_reason, rules_version, events_version, events_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(g.id, g.code, g.startedAt, g.endedAt, s.n, JSON.stringify(s.config), s.winner, s.reason, RULES_VERSION, EVENTS_VERSION, JSON.stringify(g.events)),
  ]
  for (let seat = 0; seat < s.n; seat++) {
    // 同一个账号坐了两个座位（两台手机）只记第一个
    let userId = g.userIds[seat] ?? null
    if (userId && seen.has(userId)) userId = null
    if (userId) seen.add(userId)
    let claimHash: string | null = null
    if (!userId) {
      const code = randomCode()
      codes.set(seat, code)
      claimHash = await sha256(normalizeTypedCode(code))
    }
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO game_players (game_id, seat, name, role, team, won, user_id, claim_hash, claim_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(g.id, seat, s.names[seat], s.roles[seat], teamOf(s, seat), won[seat] ? 1 : 0, userId, claimHash, claimHash ? g.endedAt + CLAIM_DAYS * 86_400_000 : null))
  }
  await env.DB.batch(stmts)
  return codes
}

interface SummaryRow { id: string; ended_at: number; player_count: number; winner: Team; end_reason: GameSummary['reason']; seat: number; name: string; role: Role; team: Team; won: number }
const toSummary = (r: SummaryRow): GameSummary => ({
  id: r.id, endedAt: r.ended_at, players: r.player_count, winner: r.winner, reason: r.end_reason,
  seat: r.seat, name: r.name, role: r.role, team: r.team, won: !!r.won,
})
const SUMMARY_SQL = 'SELECT g.id, g.ended_at, g.player_count, g.winner, g.end_reason, p.seat, p.name, p.role, p.team, p.won FROM game_players p JOIN games g ON g.id = p.game_id WHERE p.user_id = ?'

interface GameRow { id: string; started_at: number; ended_at: number; config_json: string; winner: Team; end_reason: GameRecord['reason']; rules_version: number; events_json: string }
interface PlayerRow { seat: number; name: string; role: Role; team: Team; won: number; user_id: string | null; claim_hash: string | null; claim_expires_at: number | null }

async function loadRecord(env: Env, id: string, seat: number, claimed: boolean): Promise<GameRecord | null> {
  const g = await env.DB.prepare('SELECT id, started_at, ended_at, config_json, winner, end_reason, rules_version, events_json FROM games WHERE id = ?').bind(id).first<GameRow>()
  if (!g) return null
  const { results: players } = await env.DB.prepare('SELECT seat, name, role, team, won FROM game_players WHERE game_id = ? ORDER BY seat').bind(id).all<PlayerRow>()
  return {
    id: g.id, startedAt: g.started_at, endedAt: g.ended_at, config: JSON.parse(g.config_json), winner: g.winner, reason: g.end_reason,
    rulesVersion: g.rules_version, events: JSON.parse(g.events_json),
    names: players.map((p) => p.name), roles: players.map((p) => p.role), teams: players.map((p) => p.team), won: players.map((p) => !!p.won),
    seat, claimed,
  }
}

/** 认领码对不对（没过期、还没被认领） */
async function claimValid(row: PlayerRow | null, code: unknown): Promise<boolean> {
  if (!row || !row.claim_hash || row.user_id || !row.claim_expires_at || row.claim_expires_at < Date.now()) return false
  const typed = normalizeTypedCode(code)
  return typed.length >= 12 && (await sha256(typed)) === row.claim_hash
}

/** /me/... 和 /games/... 的请求；不是这些返回 null */
export async function handleGames(request: Request, env: Env, path: string[], url: URL): Promise<Response | null> {
  if (path[0] === 'me') {
    const user = await userFromRequest(env, request)
    if (!user) return fail(401, '没有登录')
    if (path[1] === 'stats' && request.method === 'GET') {
      const { results: rows } = await env.DB.prepare('SELECT role, team, won FROM game_players WHERE user_id = ?').bind(user.id).all<{ role: Role; team: Team; won: number }>()
      const { results: recent } = await env.DB.prepare(`${SUMMARY_SQL} ORDER BY g.ended_at DESC LIMIT 10`).bind(user.id).all<SummaryRow>()
      const stats: StatsInfo = { ...computeStats(rows.map((r) => ({ role: r.role, team: r.team, won: !!r.won }))), recent: recent.map(toSummary) }
      return json(stats)
    }
    if (path[1] === 'games' && request.method === 'GET') {
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit')) || 20))
      const { results: rows } = await env.DB.prepare(`${SUMMARY_SQL} AND g.ended_at < ? ORDER BY g.ended_at DESC LIMIT ?`).bind(user.id, before, limit).all<SummaryRow>()
      return json({ games: rows.map(toSummary) })
    }
    return fail(404, 'not found')
  }

  if (path[0] !== 'games' || !path[1]) return null
  const id = path[1].slice(0, 80)

  // 认领：登录后用认领码把这局记到自己名下
  if (path[2] === 'claim' && request.method === 'POST') {
    const user = await userFromRequest(env, request)
    if (!user) return fail(401, '先登录再认领')
    const body = await readBody(request)
    const seat = Math.floor(Number(body.seat))
    const row = await env.DB.prepare('SELECT seat, name, role, team, won, user_id, claim_hash, claim_expires_at FROM game_players WHERE game_id = ? AND seat = ?').bind(id, seat).first<PlayerRow>()
    if (!(await claimValid(row, body.code))) return fail(404, '认领码不对，或者这局已经被认领、过期了')
    const mine = await env.DB.prepare('SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?').bind(id, user.id).first()
    if (mine) return fail(409, '这局已经有一个座位记在你名下了')
    const res = await env.DB.prepare('UPDATE game_players SET user_id = ?, claim_hash = NULL, claim_expires_at = NULL WHERE game_id = ? AND seat = ? AND user_id IS NULL')
      .bind(user.id, id, seat).run()
    if (!res.meta.changes) return fail(409, '这局已经被认领了')
    return json({ ok: true })
  }

  // 看一局的完整记录：只有参加的人（登录且记在名下）。不说这局存不存在
  const notFound = () => fail(404, '找不到这局，或者你没有参加')
  if (path.length === 2 && request.method === 'GET') {
    const user = await userFromRequest(env, request)
    if (!user) return notFound()
    const row = await env.DB.prepare('SELECT seat FROM game_players WHERE game_id = ? AND user_id = ?').bind(id, user.id).first<{ seat: number }>()
    const record = row ? await loadRecord(env, id, row.seat, true) : null
    return record ? json(record) : notFound()
  }
  // 没登录的人拿这个座位的认领码看（码放在请求体里，不放网址）
  if (path[2] === 'peek' && request.method === 'POST') {
    const body = await readBody(request)
    const seat = Math.floor(Number(body.seat))
    const row = await env.DB.prepare('SELECT seat, name, role, team, won, user_id, claim_hash, claim_expires_at FROM game_players WHERE game_id = ? AND seat = ?').bind(id, seat).first<PlayerRow>()
    const record = (await claimValid(row, body.code)) ? await loadRecord(env, id, seat, false) : null
    return record ? json(record) : notFound()
  }
  return fail(404, 'not found')
}
