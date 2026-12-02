// 房间：入座、换座位、交换座位、房主调座位、断线重连、队伍草稿
import { describe, expect, it } from 'vitest'
import { defaultConfig } from '../../shared/src/config'
import { connect, openRoom, settle } from './helpers'

describe('座位', () => {
  it('开局前可以换到空座位，人带着昵称走', async () => {
    const { code, players } = await openRoom(5)
    players[4].send({ type: 'leave' })
    await settle()
    expect(players[0].room().seats[4].taken).toBe(false)
    players[1].send({ type: 'claim', seat: 4, name: '玩家2' })
    await players[1].waitFor('seated', (m) => m.seat === 4)
    await settle()
    const seats = players[0].room().seats
    expect(seats[1].taken).toBe(false)
    expect(seats[4]).toMatchObject({ taken: true, name: '玩家2' })
    // 已经有人的座位不能直接坐
    const p = await connect(code)
    p.send({ type: 'hello' })
    p.send({ type: 'claim', seat: 0, name: '路人' })
    await p.waitFor('error', (m) => m.code === 'seat-taken')
  })

  it('交换座位：请求、对方同意后两个人对调，房主跟着人走', async () => {
    const { players } = await openRoom(5)
    players[0].send({ type: 'swap', seat: 3 })
    await settle()
    expect(players[3].room().swaps).toEqual([{ from: 0, to: 3 }])
    players[3].send({ type: 'swapAnswer', from: 0, accept: true })
    await players[0].waitFor('seated', (m) => m.seat === 3)
    await players[3].waitFor('seated', (m) => m.seat === 0)
    await settle()
    const room = players[1].room()
    expect(room.seats[0].name).toBe('玩家4')
    expect(room.seats[3].name).toBe('玩家1')
    expect(room.hostSeat).toBe(3)
    expect(room.swaps).toEqual([])
  })

  it('拒绝交换就什么也不变', async () => {
    const { players } = await openRoom(5)
    players[1].send({ type: 'swap', seat: 2 })
    await settle()
    players[2].send({ type: 'swapAnswer', from: 1, accept: false })
    await settle()
    expect(players[0].room().swaps).toEqual([])
    expect(players[0].room().seats[1].name).toBe('玩家2')
  })

  it('房主可以直接对调两个座位，别人不行', async () => {
    const { players } = await openRoom(5)
    players[1].send({ type: 'arrange', a: 1, b: 2 })
    await players[1].waitFor('error', (m) => m.code === 'not-allowed')
    players[0].send({ type: 'arrange', a: 1, b: 2 })
    await players[1].waitFor('seated', (m) => m.seat === 2)
    await settle()
    expect(players[0].room().seats[1].name).toBe('玩家3')
  })

  it('开局后座位固定；刷新后凭座位凭证回到原座位，看到同样的身份', async () => {
    const { code, players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[2].waitFor('game', (m) => !!m.view)
    const role = players[2].view()!.me!.role
    players[2].send({ type: 'claim', seat: 4, name: '玩家3' })
    await players[2].waitFor('error')
    const token = players[2].last('seated')!.seatToken
    players[2].close()
    const again = await connect(code)
    again.send({ type: 'hello', seatToken: token })
    await again.waitFor('seated', (m) => m.seat === 2)
    await again.waitFor('game', (m) => !!m.view?.me)
    expect(again.view()!.me!.role).toBe(role)
  })

  it('换了手机：昵称一样、原来那台不在线时可以坐回原座位', async () => {
    const { code, players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[1].waitFor('game', (m) => !!m.view)
    players[1].close()
    await settle()
    const p = await connect(code)
    p.send({ type: 'hello' })
    p.send({ type: 'claim', seat: 1, name: '玩家1' })
    await p.waitFor('error')
    p.send({ type: 'claim', seat: 1, name: '玩家2' })
    await p.waitFor('seated', (m) => m.seat === 1)
  })

  it('房主改人数：后面的人挪到前面的空座位', async () => {
    const { players } = await openRoom(7, [])
    players[2].send({ type: 'leave' })
    players[3].send({ type: 'leave' })
    await settle()
    players[0].send({ type: 'config', config: defaultConfig(5) })
    await settle()
    const room = players[0].room()
    expect(room.seats).toHaveLength(5)
    expect(room.seats.every((s) => s.taken)).toBe(true)
    expect(room.config.players).toBe(5)
  })
})

describe('队伍草稿', () => {
  it('队长发车前改队伍，所有人实时看到；发车后才开始投票', async () => {
    const { players } = await openRoom(5)
    players[0].send({ type: 'start' })
    await players[0].waitFor('game', (m) => !!m.view)
    const leader = players[0].view()!.game.leader
    const other = (leader + 1) % 5
    players[other].send({ type: 'draft', team: [0, 1], excalibur: null })
    await settle()
    expect(players[0].room().draft).toBeNull()
    players[leader].send({ type: 'draft', team: [leader], excalibur: null })
    await settle()
    expect(players[other].room().draft).toEqual({ team: [leader], excalibur: null })
    players[leader].send({ type: 'draft', team: [leader, other], excalibur: null })
    await settle()
    expect(players[3].room().draft?.team).toEqual([leader, other])
    expect(players[3].view()!.game.phase).toBe('propose')
    players[leader].send({ type: 'act', action: { type: 'propose', team: [leader, other] } })
    await players[3].waitFor('game', (m) => m.view?.game.phase === 'vote')
    await settle()
    expect(players[3].room().draft).toBeNull()
  })
})
