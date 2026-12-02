import { describe, expect, it } from 'vitest'
import { act, createSetup, type GameAction, type GameEvent, type LoggedEvent } from '../../../shared/src/engine'
import { fold } from '../../../shared/src/engine'
import type { Role } from '../../../shared/src/roles'
import { timeline } from './timeline'

describe('复盘时间线', () => {
  it('按时间顺序写出组队、投票、任务（带出失败的人）、刺杀和结果', () => {
    const roles: Role[] = ['merlin', 'percival', 'servant', 'assassin', 'morgana']
    const config = { players: 5, roles, lady: false, excalibur: false, earlyAssassin: true }
    const setup = { ...createSetup(config, ['甲', '乙', '丙', '丁', '戊'], () => 0), roles, firstLeader: 0 }
    const events: GameEvent[] = [setup]
    const run = (seat: number, a: GameAction) => {
      const r = act(fold(events)!, seat, a)
      if (!r.ok) throw new Error(r.error)
      events.push(...r.events)
    }
    run(0, { type: 'propose', team: [0, 3] })
    for (let i = 0; i < 5; i++) run(i, { type: 'vote', approve: i !== 4 })
    run(0, { type: 'quest', success: true })
    run(3, { type: 'quest', success: false })
    run(3, { type: 'assassinate', target: 1 })
    const logged = events.map((e, i) => ({ ...e, t: 1000 + i })) as LoggedEvent[]
    const items = timeline({ names: setup.names, roles, events: logged })
    expect(items.map((x) => x.title)).toEqual([
      '开局 5 人',
      '1号 甲 发车 1、4号',
      '通过',
      '任务失败 ×1',
      '提前刺杀 2号 乙',
      '好人胜',
    ])
    expect(items[2].detail).toBe('反对 5号')
    expect(items[3].detail).toBe('4号 出失败')
    expect(items[4].detail).toBe('刺错，是派西维尔')
  })
})
