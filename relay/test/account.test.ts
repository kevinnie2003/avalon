// 账号和战绩：注册登录、输错限流、改密码；战绩只返回自己的；认领码只能认领自己那一座
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { AuthResult, GameRecord, StatsInfo } from '../../shared/src/protocol'
import { api, openRoom, playOut, register, settle } from './helpers'

describe('注册和登录', () => {
  it('注册给会话；用户名不分大小写，不能重复；密码不存明文', async () => {
    const r = await register('Alice_A')
    expect(r.session.length).toBeGreaterThan(20)
    expect((await api('/auth/register', { body: { username: 'alice_a', password: 'password123' } })).status).toBe(409)
    expect((await api('/auth/register', { body: { username: 'a', password: 'password123' } })).status).toBe(400)
    expect((await api('/auth/register', { body: { username: 'bob b', password: 'password123' } })).status).toBe(400)
    expect((await api('/auth/register', { body: { username: 'shortpw', password: '123' } })).status).toBe(400)
    const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(r.user.id).first<Record<string, unknown>>()
    expect(JSON.stringify(row)).not.toContain('password123')
    const sessions = await env.DB.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').bind(r.user.id).all()
    expect(JSON.stringify(sessions.results)).not.toContain(r.session)
  })

  it('登录、查自己、退出', async () => {
    await register('登录测试')
    const bad = await api('/auth/login', { body: { username: '登录测试', password: 'wrong-password' } })
    expect(bad.status).toBe(401)
    const ok = await api<AuthResult>('/auth/login', { body: { username: '登录测试', password: 'password123' } })
    expect(ok.status).toBe(200)
    const me = await api<{ user: { username: string } }>('/auth/me', { session: ok.body.session })
    expect(me.body.user.username).toBe('登录测试')
    await api('/auth/logout', { method: 'POST', session: ok.body.session, body: {} })
    expect((await api('/auth/me', { session: ok.body.session })).status).toBe(401)
    expect((await api('/auth/me')).status).toBe(401)
  })

  it('连续输错 5 次要等一会儿，等待期间密码对了也不行', async () => {
    await register('限流测试')
    for (let i = 0; i < 5; i++) await api('/auth/login', { body: { username: '限流测试', password: 'wrong-password' } })
    const locked = await api<{ error: string }>('/auth/login', { body: { username: '限流测试', password: 'password123' } })
    expect(locked.status).toBe(429)
    expect(locked.body.error).toMatch(/秒后再试/)
  })

  it('改密码：要旧密码；改完这台还登录着，其他设备掉线，旧密码不能再用', async () => {
    const r = await register('改密测试')
    const other = await api<AuthResult>('/auth/login', { body: { username: '改密测试', password: 'password123' } })
    expect((await api('/auth/password', { body: { password: 'password123', newPassword: 'newpassword1' } })).status).toBe(401)
    expect((await api('/auth/password', { session: r.session, body: { password: 'wrong-password', newPassword: 'newpassword1' } })).status).toBe(401)
    expect((await api('/auth/password', { session: r.session, body: { password: 'password123', newPassword: '123' } })).status).toBe(400)
    expect((await api('/auth/password', { session: r.session, body: { password: 'password123', newPassword: 'newpassword1' } })).status).toBe(200)
    expect((await api('/auth/me', { session: r.session })).status).toBe(200)
    expect((await api('/auth/me', { session: other.body.session })).status).toBe(401)
    expect((await api('/auth/login', { body: { username: '改密测试', password: 'password123' } })).status).toBe(401)
    expect((await api('/auth/login', { body: { username: '改密测试', password: 'newpassword1' } })).status).toBe(200)
    expect((await api('/auth/recover', { body: { username: '改密测试', recoveryCode: 'AAAA-BBBB-CCCC-DDDD', password: 'x-password' } })).status).toBe(404)
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('users')").all<{ name: string }>()
    expect(cols.results.map((c) => c.name)).not.toContain('recovery_hash')
  })
})

describe('改用户名', () => {
  it('要密码；不能和别人重名（不分大小写）；改完用新名字登录，会话不受影响', async () => {
    const r = await register('改名前')
    await register('Taken_Name')
    const rename = (body: object, session: string | null = r.session) => api<{ user: { id: string; username: string } }>('/auth/username', { session: session ?? undefined, body })
    expect((await rename({ username: '改名后', password: 'password123' }, null)).status).toBe(401)
    expect((await rename({ username: '改名后', password: 'wrong-password' })).status).toBe(401)
    expect((await rename({ username: 'a b', password: 'password123' })).status).toBe(400)
    expect((await rename({ username: 'taken_name', password: 'password123' })).status).toBe(409)
    const ok = await rename({ username: '改名后', password: 'password123' })
    expect(ok.status).toBe(200)
    expect(ok.body.user).toEqual({ id: r.user.id, username: '改名后' })
    // 和自己现在的名字一样不算重名
    expect((await rename({ username: '改名后', password: 'password123' })).status).toBe(200)
    expect((await api<{ user: { username: string } }>('/auth/me', { session: r.session })).body.user.username).toBe('改名后')
    expect((await api('/auth/login', { body: { username: '改名前', password: 'password123' } })).status).toBe(401)
    expect((await api('/auth/login', { body: { username: '改名后', password: 'password123' } })).status).toBe(200)
    // 旧名字空出来了，别人可以注册
    expect((await api('/auth/register', { body: { username: '改名前', password: 'password123' } })).status).toBe(200)
  })
})

describe('战绩和复盘的权限', () => {
  it('只能看自己的战绩和自己参加的对局；认领码只能认领自己那一座，用一次就失效', async () => {
    const alice = await register()
    const carol = await register()
    const { players } = await openRoom(5, [alice.session])
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    const roles = await playOut(players, { assassinTarget: (r) => r.findIndex((x) => x !== 'merlin' && x !== 'assassin') })
    const gameId = players[0].room().gameId!
    const bobCode = (await players[1].waitFor('claimCode')).code
    const daveCode = (await players[2].waitFor('claimCode')).code

    // 爱丽丝登录了，自动记到她名下
    const aliceStats = await api<StatsInfo>('/me/stats', { session: alice.session })
    expect(aliceStats.body.total.games).toBe(1)
    expect(aliceStats.body.byRole[roles[0]]?.games).toBe(1)
    expect(aliceStats.body.recent[0]).toMatchObject({ id: gameId, seat: 0, role: roles[0] })
    const record = await api<GameRecord>(`/games/${gameId}`, { session: alice.session })
    expect(record.status).toBe(200)
    expect(record.body.roles).toEqual(roles)
    expect(record.body.seat).toBe(0)
    expect(record.body.events[0].type).toBe('setup')
    // 复盘里不带别人的账号
    expect(JSON.stringify(record.body)).not.toContain(alice.user.id)

    // 没参加的人、没登录的人看不到
    expect((await api(`/games/${gameId}`, { session: carol.session })).status).toBe(404)
    expect((await api(`/games/${gameId}`)).status).toBe(404)
    expect((await api<StatsInfo>('/me/stats', { session: carol.session })).body.total.games).toBe(0)
    expect((await api('/me/stats')).status).toBe(401)

    // 拿着认领码可以先看自己那一座，码和座位要对得上
    expect((await api(`/games/${gameId}/peek`, { body: { seat: 1, code: bobCode } })).status).toBe(200)
    expect((await api(`/games/${gameId}/peek`, { body: { seat: 2, code: bobCode } })).status).toBe(404)

    // 认领：要登录；码要对；同一局一个账号只能认领一座
    expect((await api(`/games/${gameId}/claim`, { body: { seat: 1, code: bobCode } })).status).toBe(401)
    const bob = await register()
    expect((await api(`/games/${gameId}/claim`, { session: bob.session, body: { seat: 1, code: daveCode } })).status).toBe(404)
    expect((await api(`/games/${gameId}/claim`, { session: alice.session, body: { seat: 1, code: bobCode } })).status).toBe(409)
    expect((await api(`/games/${gameId}/claim`, { session: bob.session, body: { seat: 1, code: bobCode } })).status).toBe(200)
    expect((await api(`/games/${gameId}/claim`, { session: carol.session, body: { seat: 1, code: bobCode } })).status).toBe(404)
    expect((await api(`/games/${gameId}/peek`, { body: { seat: 1, code: bobCode } })).status).toBe(404)
    const bobGames = await api<{ games: { id: string; seat: number }[] }>('/me/games', { session: bob.session })
    expect(bobGames.body.games).toEqual([expect.objectContaining({ id: gameId, seat: 1 })])
    expect((await api(`/games/${gameId}`, { session: bob.session })).body).toMatchObject({ seat: 1, claimed: true })
  })

  it('入座后再登录，这局也会记到名下', async () => {
    const erin = await register()
    const { players } = await openRoom(5)
    players[3].send({ type: 'auth', session: erin.session })
    await players[3].waitFor('user', (m) => m.user?.id === erin.user.id)
    await settle()
    expect(players[0].room().seats[3].account).toBe(true)
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    await playOut(players)
    await settle()
    expect(players[3].log.some((m) => m.type === 'claimCode')).toBe(false)
    expect((await api<StatsInfo>('/me/stats', { session: erin.session })).body.recent[0].seat).toBe(3)
  })
})
