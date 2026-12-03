// 账号和战绩：只能用 Google 登录（假的、过期的、别的应用的 token 都不行）；库里不存 Google 的个人信息；
// 战绩只返回自己的；认领码只能认领自己那一座
import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { AuthResult, GameRecord, StatsInfo, UserInfo } from '../../shared/src/protocol'
import { api, googleToken, openRoom, playOut, settle, signIn } from './helpers'

const google = async (credential: unknown, name?: string) => api<AuthResult>('/auth/google', { body: { credential, name } })

describe('Google 登录', () => {
  it('第一次登录自动建账号，昵称用网页带来的；同一个 Google 账号再登录还是这个账号', async () => {
    const a = await signIn('google-sub-alice', '  爱丽丝  ')
    expect(a.session.length).toBeGreaterThan(20)
    expect(a.user.name).toBe('爱丽丝')
    const again = await signIn('google-sub-alice', '别的名字')
    expect(again.user).toEqual(a.user)
    expect(again.session).not.toBe(a.session)
    // 没带昵称就随机一个
    expect((await signIn()).user.name).toMatch(/^玩家\d{4}$/)
  })

  it('库里不存 Google 的 sub、邮箱、名字，也不存会话 token 原文', async () => {
    const a = await signIn('google-sub-private-123')
    const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(a.user.id).first<Record<string, unknown>>()
    const text = JSON.stringify(row)
    for (const secret of ['google-sub-private-123', 'someone@example.com', 'Google 上的名字']) expect(text).not.toContain(secret)
    expect(Object.keys(row!).sort()).toEqual(['created_at', 'google_key', 'id', 'name'])
    const sessions = await env.DB.prepare('SELECT * FROM sessions WHERE user_id = ?').bind(a.user.id).all()
    expect(JSON.stringify(sessions.results)).not.toContain(a.session)
  })

  it('假的、过期的、别的应用的、被改过的 token 都登不进', async () => {
    const now = Math.floor(Date.now() / 1000)
    const bad = [
      undefined,
      'not-a-jwt',
      await googleToken({ aud: 'someone-else.apps.googleusercontent.com' }),
      await googleToken({ iss: 'https://evil.example.com' }),
      await googleToken({ exp: now - 3600 }),
      await googleToken({ sub: '' }),
      await googleToken({}, { kid: 'unknown-key' }),
      await googleToken({}, { alg: 'HS256' }),
    ]
    // 改了内容但签名还是原来的
    const [h, , sig] = (await googleToken({ sub: 'victim' })).split('.')
    const forged = btoa(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'x', sub: 'attacker', exp: now + 3600 })).replace(/=+$/, '')
    bad.push(`${h}.${forged}.${sig}`)
    bad.push(`${h}.${(await googleToken({ sub: 'victim' })).split('.')[1]}.`)
    for (const credential of bad) expect((await google(credential)).status).toBe(401)
    // 旧的用户名密码接口没有了
    expect((await api('/auth/login', { body: { username: 'a', password: 'password123' } })).status).toBe(404)
    expect((await api('/auth/register', { body: { username: 'a', password: 'password123' } })).status).toBe(404)
  })

  it('查自己、改昵称、退出', async () => {
    const a = await signIn(undefined, '原来的')
    const me = await api<{ user: UserInfo }>('/auth/me', { session: a.session })
    expect(me.body.user).toEqual(a.user)
    expect((await api('/auth/name', { body: { name: '新昵称' } })).status).toBe(401)
    expect((await api('/auth/name', { session: a.session, body: { name: '   ' } })).status).toBe(400)
    const renamed = await api<{ user: UserInfo }>('/auth/name', { session: a.session, body: { name: '一个特别特别特别长的昵称啊啊啊' } })
    expect(renamed.body.user.name.length).toBeLessThanOrEqual(12)
    expect((await api<{ user: UserInfo }>('/auth/me', { session: a.session })).body.user.name).toBe(renamed.body.user.name)
    await api('/auth/logout', { method: 'POST', session: a.session, body: {} })
    expect((await api('/auth/me', { session: a.session })).status).toBe(401)
    expect((await api('/auth/me')).status).toBe(401)
  })

  it('删除账号：会话作废，打过的局不再关联；同一个 Google 账号再登录是新账号', async () => {
    const a = await signIn('google-sub-leaver')
    const { players } = await openRoom(5, [a.session])
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    await playOut(players)
    await settle()
    expect((await api<StatsInfo>('/me/stats', { session: a.session })).body.total.games).toBe(1)
    expect((await api('/auth/delete', { body: {} })).status).toBe(401)
    expect((await api('/auth/delete', { session: a.session, body: {} })).status).toBe(200)
    expect((await api('/auth/me', { session: a.session })).status).toBe(401)
    expect(await env.DB.prepare('SELECT 1 FROM users WHERE id = ?').bind(a.user.id).first()).toBeNull()
    expect(await env.DB.prepare('SELECT 1 FROM game_players WHERE user_id = ?').bind(a.user.id).first()).toBeNull()
    const back = await signIn('google-sub-leaver')
    expect(back.user.id).not.toBe(a.user.id)
    expect((await api<StatsInfo>('/me/stats', { session: back.session })).body.total.games).toBe(0)
  })
})

describe('战绩和复盘的权限', () => {
  it('只能看自己的战绩和自己参加的对局；认领码只能认领自己那一座，用一次就失效', async () => {
    const alice = await signIn()
    const carol = await signIn()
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
    const bob = await signIn()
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
    const erin = await signIn()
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
