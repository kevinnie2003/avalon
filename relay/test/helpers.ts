// 测试用的小工具：开房间、连 WebSocket、记下收到的消息
import { exports as workerExports } from 'cloudflare:workers'
import type { AuthResult, ClientMessage, RoomInfo, ServerMessage } from '../../shared/src/protocol'
import type { GameView } from '../../shared/src/view'
import { QUEST_SIZES } from '../../shared/src/config'
import type { Role } from '../../shared/src/roles'

/** 被测的 Worker（默认导出） */
const SELF = (workerExports as unknown as { default: Fetcher }).default

export const BASE = 'https://relay.test'

export class Client {
  log: ServerMessage[] = []
  constructor(public ws: WebSocket) {
    ws.addEventListener('message', (e) => { this.log.push(JSON.parse(String(e.data)) as ServerMessage) })
  }
  send(msg: ClientMessage) { this.ws.send(JSON.stringify(msg)) }
  async waitFor<T extends ServerMessage['type']>(type: T, pred: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, since = 0) {
    // CI 的机器慢，给足 10 秒
    for (const end = Date.now() + 10_000; Date.now() < end;) {
      const hit = this.log.slice(since).reverse().find((m) => m.type === type && pred(m as Extract<ServerMessage, { type: T }>))
      if (hit) return hit as Extract<ServerMessage, { type: T }>
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error(`等不到 ${type}`)
  }
  last<T extends ServerMessage['type']>(type: T) {
    return this.log.filter((m) => m.type === type).at(-1) as Extract<ServerMessage, { type: T }> | undefined
  }
  room(): RoomInfo { return this.last('room')!.room }
  view(): GameView | null { return this.last('game')?.view ?? null }
  seat(): number | null { return this.last('seated')?.seat ?? null }
  errors() { return this.log.filter((m) => m.type === 'error') as Extract<ServerMessage, { type: 'error' }>[] }
  close() { this.ws.close() }
}

export const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))

export async function connect(code: string): Promise<Client> {
  const res = await SELF.fetch(`${BASE}/rooms/${code}/ws`, { headers: { Upgrade: 'websocket' } })
  const ws = res.webSocket
  if (!ws) throw new Error('没连上 WebSocket')
  ws.accept()
  return new Client(ws)
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; session?: string } = {}): Promise<{ status: number; body: T }> {
  const res = await SELF.fetch(`${BASE}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(init.session ? { Authorization: `Bearer ${init.session}` } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  })
  return { status: res.status, body: (await res.json()) as T }
}

let userCount = 0
export async function register(name?: string): Promise<AuthResult> {
  const username = name ?? `user_${++userCount}_${Math.floor(Math.random() * 1e6)}`
  const res = await api<AuthResult>('/auth/register', { body: { username, password: 'password123' } })
  if (res.status !== 200) throw new Error(`注册失败 ${JSON.stringify(res.body)}`)
  return res.body
}

/** 开房间，n 个玩家依次坐 0..n-1 号（第一个人是房主）；sessions[i] 有值的玩家带着登录状态进来 */
export async function openRoom(n: number, sessions: (string | undefined)[] = []) {
  const res = await SELF.fetch(`${BASE}/rooms`, { method: 'POST', body: JSON.stringify({ players: n }) })
  const { code, hostToken } = (await res.json()) as { code: string; hostToken: string }
  const players: Client[] = []
  for (let seat = 0; seat < n; seat++) {
    const p = await connect(code)
    p.send({ type: 'hello', session: sessions[seat] })
    await p.waitFor('room')
    p.send({ type: 'claim', seat, name: `玩家${seat + 1}`, hostToken: seat === 0 ? hostToken : undefined })
    await p.waitFor('seated')
    players.push(p)
  }
  await settle()
  return { code, hostToken, players }
}

/** 让所有人照常玩下去，直到结束。evilFails：坏人在任务里出失败；assassinTarget：刺杀谁 */
export async function playOut(players: Client[], opts: { evilFails?: boolean; assassinTarget?: (roles: Role[]) => number } = {}) {
  const roles = players.map((p) => p.view()!.me!.role)
  for (let step = 0; step < 200; step++) {
    const g = players[0].view()!.game
    if (g.phase === 'ended') return roles
    const n = g.n
    const before = players[0].log.length
    if (g.phase === 'propose') {
      const team = Array.from({ length: QUEST_SIZES[n][g.quest] }, (_, i) => (g.leader + i) % n)
      players[g.leader].send({ type: 'draft', team, excalibur: null })
      players[g.leader].send({ type: 'act', action: { type: 'propose', team } })
    } else if (g.phase === 'vote') {
      players.forEach((p) => p.send({ type: 'act', action: { type: 'vote', approve: true } }))
    } else if (g.phase === 'quest') {
      for (const x of g.team) {
        const evil = ['assassin', 'morgana', 'mordred', 'oberon', 'minion'].includes(roles[x])
        players[x].send({ type: 'act', action: { type: 'quest', success: !(evil && opts.evilFails) } })
      }
    } else if (g.phase === 'lady') {
      const holder = g.ladyHolder!
      const used = new Set([g.ladyHolder, ...g.ladyChecks.map((c) => c.holder)])
      const target = Array.from({ length: n }, (_, i) => i).find((i) => i !== holder && !used.has(i))!
      players[holder].send({ type: 'act', action: { type: 'lady', target } })
    } else if (g.phase === 'assassin') {
      const assassin = roles.indexOf('assassin')
      const target = opts.assassinTarget?.(roles) ?? (assassin + 1) % n
      players[assassin].send({ type: 'act', action: { type: 'assassinate', target } })
    }
    await players[0].waitFor('game', () => true, before)
    await settle(30)
  }
  throw new Error('一局没打完')
}
