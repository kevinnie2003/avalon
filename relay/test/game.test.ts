// 完整打一局：检查每个人收到的所有消息里只有自己该看的东西；结束后存进 D1、发认领码
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { knowledge } from '../../shared/src/view'
import { openRoom, playOut, register, settle } from './helpers'

/** 结束前公开部分里绝不能出现的字段 */
const SECRET_KEYS = new Set(['roles', 'teams', 'cards', 'original', 'evil', 'loyaltyDeck', 'won'])

function secretKeys(obj: unknown, path = ''): string[] {
  if (!obj || typeof obj !== 'object') return []
  return Object.entries(obj).flatMap(([k, v]) => [
    ...(SECRET_KEYS.has(k) && !(path.endsWith('config') && k === 'roles') ? [`${path}.${k}`] : []),
    ...secretKeys(v, `${path}.${k}`),
  ])
}

describe('隐藏信息', () => {
  it('打完一局 7 人局（带湖中仙女）：每个人只收到自己的身份和该知道的人，结束前看不到别人的牌和查验结果', async () => {
    const { players } = await openRoom(7)
    players[0].send({ type: 'start' })
    for (const p of players) await p.waitFor('game', (m) => !!m.view?.me)
    const roles = await playOut(players, { evilFails: true })

    players.forEach((p, seat) => {
      const games = p.log.filter((m) => m.type === 'game').map((m) => m.view!).filter(Boolean)
      expect(games.length).toBeGreaterThan(5)
      for (const v of games) {
        // 身份永远是自己的
        expect(v.me?.seat).toBe(seat)
        expect(v.me?.role).toBe(roles[seat])
        expect(v.me?.knows).toEqual(knowledge(roles, seat))
        // 湖中仙女的结果只在查验人自己那里
        for (const r of v.me?.ladyResults ?? []) expect(v.game.ladyChecks.some((c) => c.holder === seat && c.target === r.target)).toBe(true)
        if (v.game.phase !== 'ended') {
          expect(v.game.ended).toBeNull()
          expect(secretKeys(v.game)).toEqual([])
          // 投票结果只在投完后出现
          for (const pr of v.game.proposals) if (pr.passed === null) expect(pr.votes).toBeNull()
        }
      }
      // 房间信息里也没有身份
      for (const m of p.log.filter((x) => x.type === 'room')) expect(secretKeys({ ...m.room, config: undefined })).toEqual([])
    })

    // 结束后所有人看到全部身份
    const end = players[3].view()!.game.ended!
    expect(end.roles).toEqual(roles)
    expect(end.winner).toBe('evil')
  })

  it('旁观（公共大屏）收不到任何身份', async () => {
    const { code, players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    const { connect } = await import('./helpers')
    const board = await connect(code)
    board.send({ type: 'hello' })
    await board.waitFor('game', (m) => !!m.view)
    expect(board.view()!.me).toBeNull()
    expect(secretKeys(board.view()!.game)).toEqual([])
  })

  it('不是自己的回合不能替别人操作；好人不能出失败', async () => {
    const { players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    const g = players[0].view()!.game
    const notLeader = (g.leader + 1) % 5
    players[notLeader].send({ type: 'act', action: { type: 'propose', team: [0, 1] } })
    await players[notLeader].waitFor('error', (m) => m.message.includes('队长'))
    players[g.leader].send({ type: 'act', action: { type: 'propose', team: [g.leader, notLeader] } })
    await players[0].waitFor('game', (m) => m.view?.game.phase === 'vote')
    players.forEach((p) => p.send({ type: 'act', action: { type: 'vote', approve: true } }))
    await players[0].waitFor('game', (m) => m.view?.game.phase === 'quest')
    const good = [g.leader, notLeader].find((x) => players[x].view()!.me!.team === 'good')
    if (good !== undefined) {
      players[good].send({ type: 'act', action: { type: 'quest', success: false } })
      await players[good].waitFor('error', (m) => m.message.includes('好人只能出成功'))
    }
  })
})

describe('存档和认领码', () => {
  it('结束后整局写进 D1；登录的人自动记到名下，没登录的人各自收到自己的认领码', async () => {
    const alice = await register()
    const { players } = await openRoom(5, [alice.session])
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    const roles = await playOut(players, { assassinTarget: (r) => r.indexOf('merlin') })
    const gameId = players[0].room().gameId!
    for (let seat = 1; seat < 5; seat++) {
      const m = await players[seat].waitFor('claimCode')
      expect(m.seat).toBe(seat)
      expect(m.gameId).toBe(gameId)
      // 别人的认领码不会发给我
      expect(players[seat].log.filter((x) => x.type === 'claimCode').every((x) => x.seat === seat)).toBe(true)
    }
    await settle()
    expect(players[0].log.some((m) => m.type === 'claimCode')).toBe(false)

    const game = await env.DB.prepare('SELECT winner, end_reason, events_json FROM games WHERE id = ?').bind(gameId).first<{ winner: string; end_reason: string; events_json: string }>()
    expect(game).toMatchObject({ winner: 'evil', end_reason: 'assassin_hit' })
    const events = JSON.parse(game!.events_json) as { type: string }[]
    expect(events[0].type).toBe('setup')
    expect(events.filter((e) => e.type === 'vote')).toHaveLength(15)
    const { results: rows } = await env.DB.prepare('SELECT seat, role, user_id, claim_hash FROM game_players WHERE game_id = ? ORDER BY seat').bind(gameId).all<{ seat: number; role: string; user_id: string | null; claim_hash: string | null }>()
    expect(rows.map((r) => r.role)).toEqual(roles)
    expect(rows[0].user_id).toBe(alice.user.id)
    expect(rows[0].claim_hash).toBeNull()
    expect(rows.slice(1).every((r) => r.user_id === null && r.claim_hash)).toBe(true)
    // 认领码明文不进库
    const code = players[1].last('claimCode')!.code
    expect(JSON.stringify(rows)).not.toContain(code)
  })

  it('房主开下一局：座位保留，回到大厅', async () => {
    const { players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    await playOut(players)
    players[0].send({ type: 'again' })
    await players[2].waitFor('room', (m) => m.room.status === 'lobby')
    await players[2].waitFor('game', (m) => m.view === null)
    expect(players[2].room().seats.every((s) => s.taken)).toBe(true)
  })
})
