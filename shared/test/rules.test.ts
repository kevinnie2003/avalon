// 规则测试：人数配置、谁看到谁、否决计数、任务成败、刺杀、湖中仙女、王者之剑、兰斯洛特、战绩统计
import { describe, expect, it } from 'vitest'
import { QUEST_SIZES, TEAM_SIZE, defaultConfig, failsNeeded, fillRoles, validateConfig, type GameConfig } from '../src/config'
import { act, apply, createSetup, fold, results, teamOf, type GameAction, type GameEvent, type GameState } from '../src/engine'
import { ROLE_TEAM, type Role } from '../src/roles'
import { computeStats, winRate } from '../src/stats'
import { knowledge, viewFor } from '../src/view'

/** 按给定的座位身份开一局（不随机），队长从 firstLeader 开始 */
function start(roles: Role[], opts: Partial<GameConfig> & { firstLeader?: number; ladyHolder?: number | null; deck?: ('stay' | 'switch')[] } = {}): GameState {
  const config: GameConfig = { players: roles.length, roles, lady: false, excalibur: false, earlyAssassin: false, ...opts }
  const firstLeader = opts.firstLeader ?? 0
  return apply(null, {
    type: 'setup', config, names: roles.map((_, i) => `P${i + 1}`), roles, firstLeader,
    ladyHolder: config.lady ? (opts.ladyHolder ?? (firstLeader - 1 + roles.length) % roles.length) : null,
    loyaltyDeck: opts.deck ?? (roles.includes('lancelotGood') ? ['stay', 'stay', 'stay', 'switch', 'switch'] : []),
  })
}

function must(s: GameState, seat: number, action: GameAction): GameState {
  const r = act(s, seat, action)
  if (!r.ok) throw new Error(`${seat} ${action.type}: ${r.error}`)
  return r.state
}

function err(s: GameState, seat: number, action: GameAction): string {
  const r = act(s, seat, action)
  if (r.ok) throw new Error('应该不合法')
  return r.error
}

/** 当前队长组一支队伍（默认从队长开始往后数），所有人按 approve 投票 */
function proposeAndVote(s: GameState, approve: boolean | boolean[], team?: number[], excalibur?: number): GameState {
  const size = QUEST_SIZES[s.n][s.quest]
  const t = team ?? Array.from({ length: size }, (_, i) => (s.leader + i) % s.n)
  s = must(s, s.leader, { type: 'propose', team: t, excalibur: excalibur ?? (s.config.excalibur ? t.find((x) => x !== s.leader) : null) })
  for (let i = 0; i < s.n; i++) s = must(s, i, { type: 'vote', approve: Array.isArray(approve) ? approve[i] : approve })
  return s
}

/** 队员出牌：fail 里的座位出失败，其他出成功 */
function playQuest(s: GameState, fail: number[] = []): GameState {
  for (const x of [...s.team]) if (s.phase === 'quest') s = must(s, x, { type: 'quest', success: !fail.includes(x) })
  return s
}

const FIVE: Role[] = ['merlin', 'percival', 'servant', 'assassin', 'morgana']

describe('人数配置', () => {
  it('好人坏人数量和任务人数是标准的', () => {
    expect(TEAM_SIZE[5]).toEqual({ good: 3, evil: 2 })
    expect(TEAM_SIZE[7]).toEqual({ good: 4, evil: 3 })
    expect(TEAM_SIZE[10]).toEqual({ good: 6, evil: 4 })
    expect(QUEST_SIZES[5]).toEqual([2, 3, 2, 3, 3])
    expect(QUEST_SIZES[8]).toEqual([3, 4, 4, 5, 5])
  })

  it('7 人以上第 4 个任务要两张失败', () => {
    expect(failsNeeded(6, 3)).toBe(1)
    expect(failsNeeded(7, 3)).toBe(2)
    expect(failsNeeded(10, 3)).toBe(2)
    expect(failsNeeded(10, 4)).toBe(1)
  })

  it('每个人数的推荐配置都合法', () => {
    for (let n = 5; n <= 10; n++) {
      const c = defaultConfig(n)
      expect(validateConfig(c)).toBeNull()
      expect(c.roles.filter((r) => ROLE_TEAM[r] === 'evil')).toHaveLength(TEAM_SIZE[n].evil)
    }
  })

  it('不合法的配置会被拒绝', () => {
    const base = defaultConfig(5)
    expect(validateConfig({ ...base, players: 4 })).toBeTruthy()
    expect(validateConfig({ ...base, roles: ['merlin', 'servant', 'servant', 'servant', 'assassin'] })).toMatch(/坏人/)
    expect(validateConfig({ ...base, roles: ['merlin', 'merlin', 'servant', 'assassin', 'minion'] })).toMatch(/只能有一个/)
    expect(validateConfig({ ...base, roles: ['merlin', 'servant', 'servant', 'minion', 'minion'] })).toMatch(/梅林和刺客/)
    expect(validateConfig({ ...base, roles: ['servant', 'servant', 'lancelotGood', 'minion', 'minion'] })).toMatch(/兰斯洛特/)
    expect(fillRoles(5, ['assassin', 'morgana', 'mordred'])).toBeNull()
  })
})

describe('谁看到谁', () => {
  const roles: Role[] = ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'mordred', 'oberon', 'minion', 'servant']
  const seen = (seat: number) => knowledge(roles, seat).map((k) => `${k.seat}:${k.tag}`).sort()

  it('梅林看到除莫德雷德以外的坏人（包括奥伯伦）', () => {
    expect(seen(0)).toEqual(['4:evil', '5:evil', '7:evil', '8:evil'])
  })
  it('派西维尔看到梅林和莫甘娜，分不清', () => {
    expect(seen(1)).toEqual(['0:merlinOrMorgana', '5:merlinOrMorgana'])
  })
  it('坏人互相认识，但看不到奥伯伦', () => {
    expect(seen(4)).toEqual(['5:evil', '6:evil', '8:evil'])
    expect(seen(6)).toEqual(['4:evil', '5:evil', '8:evil'])
  })
  it('奥伯伦和忠臣谁也看不到', () => {
    expect(seen(7)).toEqual([])
    expect(seen(2)).toEqual([])
  })
  it('坏兰斯洛特和坏人互相认识，梅林也看得到他；好兰斯洛特什么也不知道', () => {
    const r: Role[] = ['merlin', 'lancelotGood', 'servant', 'servant', 'assassin', 'lancelotEvil', 'servant']
    expect(knowledge(r, 0).map((k) => k.seat).sort()).toEqual([4, 5])
    expect(knowledge(r, 4).map((k) => k.seat)).toEqual([5])
    expect(knowledge(r, 1)).toEqual([])
  })
})

describe('开局', () => {
  it('随机发身份，角色和配置一致；湖中仙女在首个队长的上一个座位', () => {
    let i = 0
    const rand = () => [0.42, 0.13, 0.77, 0.5, 0.91, 0.3, 0.6, 0.05][i++ % 8]
    const config = defaultConfig(7)
    const ev = createSetup(config, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], rand)
    expect([...ev.roles].sort()).toEqual([...config.roles].sort())
    expect(ev.ladyHolder).toBe((ev.firstLeader + 6) % 7)
  })
})

describe('组队和投票', () => {
  it('只有队长能组队，人数要对', () => {
    const s = start(FIVE, { firstLeader: 2 })
    expect(err(s, 0, { type: 'propose', team: [0, 1] })).toMatch(/队长/)
    expect(err(s, 2, { type: 'propose', team: [0, 1, 2] })).toMatch(/2 个人/)
    expect(err(s, 2, { type: 'propose', team: [0, 9] })).toMatch(/不存在/)
  })

  it('过半赞成才通过，平票算否决', () => {
    const s6 = start(['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana'])
    const tie = proposeAndVote(s6, [true, true, true, false, false, false])
    expect(tie.phase).toBe('propose')
    expect(tie.attempt).toBe(1)
    expect(tie.leader).toBe(1)
    const pass = proposeAndVote(s6, [true, true, true, true, false, false])
    expect(pass.phase).toBe('quest')
  })

  it('最后一票之前可以改票，投完后公开每个人投了什么', () => {
    let s = start(FIVE)
    s = must(s, 0, { type: 'propose', team: [0, 1] })
    s = must(s, 1, { type: 'vote', approve: false })
    s = must(s, 1, { type: 'vote', approve: true })
    for (const i of [0, 2, 3, 4]) s = must(s, i, { type: 'vote', approve: i !== 4 })
    expect(s.proposals[0].votes).toEqual([true, true, true, true, false])
    expect(s.proposals[0].passed).toBe(true)
  })

  it('连续五次组队被否决，坏人直接赢；否决次数每个任务重新算', () => {
    let s = start(FIVE)
    for (let i = 0; i < 4; i++) s = proposeAndVote(s, false)
    expect(s.attempt).toBe(4)
    expect(s.phase).toBe('propose')
    s = proposeAndVote(s, true)
    s = playQuest(s)
    expect(s.attempt).toBe(0)
    for (let i = 0; i < 5; i++) s = proposeAndVote(s, false)
    expect(s.phase).toBe('ended')
    expect(s.winner).toBe('evil')
    expect(s.reason).toBe('rejects')
  })
})

describe('任务', () => {
  it('只有队员能出牌，好人只能出成功', () => {
    let s = start(FIVE)
    s = proposeAndVote(s, true, [0, 3])
    expect(err(s, 1, { type: 'quest', success: true })).toMatch(/不在/)
    expect(err(s, 0, { type: 'quest', success: false })).toMatch(/好人只能出成功/)
    s = must(s, 3, { type: 'quest', success: false })
    s = must(s, 0, { type: 'quest', success: true })
    expect(s.results[0]).toMatchObject({ fails: 1, success: false })
  })

  it('7 人局第 4 个任务一张失败还算成功，两张才失败', () => {
    const roles: Role[] = ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'minion']
    // 失败、成功、成功之后第 4 个任务只有一张失败：算成功，三胜进刺杀
    let s = start(roles)
    s = proposeAndVote(s, true, [0, 4]); s = playQuest(s, [4])
    s = proposeAndVote(s, true, [0, 1, 2]); s = playQuest(s)
    s = proposeAndVote(s, true, [0, 1, 2]); s = playQuest(s)
    s = proposeAndVote(s, true, [0, 1, 4, 5]); s = playQuest(s, [4])
    expect(s.results[3]).toMatchObject({ fails: 1, success: true })
    expect(s.phase).toBe('assassin')
    s = start(roles)
    s = proposeAndVote(s, true, [0, 4]); s = playQuest(s, [4])
    s = proposeAndVote(s, true, [0, 1, 2]); s = playQuest(s)
    s = proposeAndVote(s, true, [0, 1, 4]); s = playQuest(s, [4])
    s = proposeAndVote(s, true, [0, 1, 4, 5]); s = playQuest(s, [4, 5])
    expect(s.results[3]).toMatchObject({ fails: 2, success: false })
    expect(s.winner).toBe('evil')
    expect(s.reason).toBe('quests_evil')
  })

  it('没有梅林的局三个任务成功好人直接赢', () => {
    let s = start(['servant', 'servant', 'servant', 'minion', 'minion'])
    for (let q = 0; q < 3; q++) { s = proposeAndVote(s, true, [0, 1, 2].slice(0, QUEST_SIZES[5][q])); s = playQuest(s) }
    expect(s.winner).toBe('good')
    expect(s.reason).toBe('quests_good')
  })
})

describe('刺杀', () => {
  const threeWins = (roles: Role[], opts: Partial<GameConfig> = {}) => {
    let s = start(roles, opts)
    for (let q = 0; q < 3; q++) { s = proposeAndVote(s, true, [0, 1, 2].slice(0, QUEST_SIZES[5][q])); s = playQuest(s) }
    return s
  }

  it('三个任务成功后刺客刺中梅林坏人赢', () => {
    const s = threeWins(FIVE)
    expect(s.phase).toBe('assassin')
    expect(err(s, 0, { type: 'assassinate', target: 1 })).toMatch(/刺客/)
    const end = must(s, 3, { type: 'assassinate', target: 0 })
    expect(end.winner).toBe('evil')
    expect(end.reason).toBe('assassin_hit')
    expect(results(end)).toEqual([false, false, false, true, true])
  })

  it('刺错了好人赢', () => {
    const end = must(threeWins(FIVE), 3, { type: 'assassinate', target: 1 })
    expect(end.winner).toBe('good')
    expect(end.reason).toBe('assassin_miss')
  })

  it('没开提前刺杀时，任务中途不能刺杀', () => {
    expect(err(start(FIVE), 3, { type: 'assassinate', target: 0 })).toMatch(/不是刺杀/)
  })

  it('提前刺杀：中途刺中梅林坏人赢，刺错好人赢', () => {
    const s = start(FIVE, { earlyAssassin: true })
    expect(must(s, 3, { type: 'assassinate', target: 0 })).toMatchObject({ winner: 'evil', reason: 'early_hit' })
    expect(must(s, 3, { type: 'assassinate', target: 2 })).toMatchObject({ winner: 'good', reason: 'early_miss' })
  })
})

describe('湖中仙女', () => {
  const roles: Role[] = ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'minion']

  it('第 2、3、4 个任务后由持有人查验，结果是真阵营；拿过的人不能再被查', () => {
    let s = start(roles, { lady: true })
    expect(s.ladyHolder).toBe(6)
    s = proposeAndVote(s, true, [0, 1]); s = playQuest(s)
    expect(s.phase).toBe('propose')
    s = proposeAndVote(s, true, [0, 1, 4]); s = playQuest(s, [4])
    expect(s.phase).toBe('lady')
    expect(err(s, 0, { type: 'lady', target: 1 })).toMatch(/不在你手上/)
    expect(err(s, 6, { type: 'lady', target: 6 })).toMatch(/其他人/)
    s = must(s, 6, { type: 'lady', target: 4 })
    expect(s.ladyChecks[0]).toEqual({ holder: 6, target: 4, evil: true })
    expect(s.ladyHolder).toBe(4)
    s = proposeAndVote(s, true, [0, 1, 2]); s = playQuest(s)
    expect(s.phase).toBe('lady')
    expect(err(s, 4, { type: 'lady', target: 6 })).toMatch(/拿过/)
  })
})

describe('王者之剑', () => {
  it('队长把剑交给一名队员；出完牌后他可以翻转另一名队员的牌，自己看到原来的牌', () => {
    let s = start(FIVE, { excalibur: true })
    expect(err(s, 0, { type: 'propose', team: [0, 3] })).toMatch(/王者之剑/)
    expect(err(s, 0, { type: 'propose', team: [0, 3], excalibur: 0 })).toMatch(/队长不能/)
    s = proposeAndVote(s, true, [0, 3], 3)
    s = must(s, 0, { type: 'quest', success: true })
    s = must(s, 3, { type: 'quest', success: true })
    expect(s.phase).toBe('excalibur')
    expect(err(s, 0, { type: 'excalibur', target: 3 })).toMatch(/不在你手上/)
    expect(err(s, 3, { type: 'excalibur', target: 3 })).toMatch(/另一名/)
    s = must(s, 3, { type: 'excalibur', target: 0 })
    expect(s.results[0]).toMatchObject({ fails: 1, success: false })
    expect(viewFor(s, 3).me?.excaliburSeen).toEqual([{ quest: 0, target: 0, original: true }])
    expect(viewFor(s, 0).me?.excaliburSeen).toEqual([])
    expect(viewFor(s, 0).game.quests[0].excalibur).toEqual({ holder: 3, target: 0 })
  })

  it('也可以不用', () => {
    let s = start(FIVE, { excalibur: true })
    s = proposeAndVote(s, true, [0, 3], 3)
    s = playQuest(s, [3])
    s = must(s, 3, { type: 'excalibur', target: null })
    expect(s.results[0]).toMatchObject({ fails: 1, success: false })
  })
})

describe('兰斯洛特', () => {
  const roles: Role[] = ['merlin', 'lancelotGood', 'servant', 'servant', 'assassin', 'lancelotEvil', 'minion']

  it('第 3 个任务起每轮翻一张忠诚卡，换边后两个兰斯洛特阵营对调', () => {
    let s = start(roles, { deck: ['switch', 'stay', 'switch', 'stay', 'stay'] })
    s = proposeAndVote(s, true, [0, 2]); s = playQuest(s)
    expect(s.loyaltyFlips).toEqual([])
    s = proposeAndVote(s, true, [0, 2, 3]); s = playQuest(s)
    expect(s.loyaltyFlips).toEqual(['switch'])
    expect(teamOf(s, 1)).toBe('evil')
    expect(teamOf(s, 5)).toBe('good')
    // 换边后好兰斯洛特变成坏人，可以出失败；坏兰斯洛特只能出成功
    s = proposeAndVote(s, true, [1, 5, 0])
    expect(err(s, 5, { type: 'quest', success: false })).toMatch(/好人只能/)
    s = playQuest(s, [1])
    expect(s.results[2].success).toBe(false)
    expect(s.loyaltyFlips).toEqual(['switch', 'stay'])
  })

  it('否决后重新组队不会再翻牌', () => {
    let s = start(roles)
    s = proposeAndVote(s, true, [0, 2]); s = playQuest(s)
    s = proposeAndVote(s, true, [0, 2, 3]); s = playQuest(s)
    expect(s.loyaltyFlips).toHaveLength(1)
    s = proposeAndVote(s, false)
    expect(s.loyaltyFlips).toHaveLength(1)
  })
})

describe('每个人看到的东西', () => {
  it('对局中只看到自己的身份；别人的票投完前看不到；任务牌只公开失败张数', () => {
    let s = start(FIVE)
    s = must(s, 0, { type: 'propose', team: [0, 3] })
    s = must(s, 0, { type: 'vote', approve: false })
    const v1 = viewFor(s, 1)
    expect(v1.me?.role).toBe('percival')
    expect(v1.me?.vote).toBeNull()
    expect(v1.game.voted).toEqual([true, false, false, false, false])
    expect(v1.game.proposals[0].votes).toBeNull()
    expect(v1.game.ended).toBeNull()
    // 公开的角色表按固定顺序排，看不出谁拿了什么
    expect(v1.game.config.roles).toEqual(['merlin', 'percival', 'servant', 'assassin', 'morgana'])
    expect(viewFor(start(['servant', 'percival', 'merlin', 'morgana', 'assassin']), 0).game.config.roles).toEqual(['merlin', 'percival', 'servant', 'assassin', 'morgana'])
    expect(viewFor(s, 0).me?.vote).toBe(false)
    for (let i = 1; i < 5; i++) s = must(s, i, { type: 'vote', approve: true })
    s = must(s, 3, { type: 'quest', success: false })
    const mid = viewFor(s, 0)
    expect(mid.me?.card).toBeNull()
    expect(mid.game.played).toEqual([false, false, false, true, false])
    expect(viewFor(s, 3).me?.card).toBe(false)
    s = must(s, 0, { type: 'quest', success: true })
    const after = viewFor(s, 1)
    expect(after.game.quests[0]).toEqual({ quest: 0, leader: 0, team: [0, 3], fails: 1, success: false, excalibur: null })
    expect(Object.keys(after.game.quests[0])).not.toContain('cards')
  })

  it('旁观者（公共大屏）没有任何身份信息', () => {
    const v = viewFor(start(FIVE), null)
    expect(v.me).toBeNull()
    expect(v.game.ended).toBeNull()
  })

  it('湖中仙女的结果只有查验的人知道', () => {
    const roles: Role[] = ['merlin', 'percival', 'servant', 'servant', 'assassin', 'morgana', 'minion']
    let s = start(roles, { lady: true })
    s = proposeAndVote(s, true, [0, 1]); s = playQuest(s)
    s = proposeAndVote(s, true, [0, 1, 2]); s = playQuest(s)
    s = must(s, 6, { type: 'lady', target: 4 })
    expect(viewFor(s, 6).me?.ladyResults).toEqual([{ target: 4, evil: true }])
    expect(viewFor(s, 0).me?.ladyResults).toEqual([])
    expect(viewFor(s, 0).game.ladyChecks).toEqual([{ holder: 6, target: 4 }])
  })

  it('结束后公开所有身份和每个人出的牌', () => {
    let s = start(FIVE, { earlyAssassin: true })
    s = proposeAndVote(s, true, [0, 3]); s = playQuest(s, [3])
    s = must(s, 3, { type: 'assassinate', target: 1 })
    const v = viewFor(s, 2)
    expect(v.game.ended?.roles).toEqual(FIVE)
    expect(v.game.ended?.quests[0].cards).toEqual([true, null, null, false, null])
    expect(v.game.ended?.won).toEqual([true, true, true, false, false])
  })
})

describe('整局重现', () => {
  it('事件从头叠加得到同样的局面', () => {
    let s = start(FIVE)
    const log: GameEvent[] = []
    const push = (st: GameState, seat: number, a: GameAction) => { const r = act(st, seat, a); if (!r.ok) throw new Error(r.error); log.push(...r.events); return r.state }
    s = push(s, 0, { type: 'propose', team: [0, 1] })
    for (let i = 0; i < 5; i++) s = push(s, i, { type: 'vote', approve: true })
    const setup = { type: 'setup' as const, config: s.config, names: s.names, roles: s.roles, firstLeader: 0, ladyHolder: null, loyaltyDeck: [] }
    expect(fold([setup, ...log])).toEqual(s)
  })
})

describe('战绩统计', () => {
  it('总场次、胜率、按阵营和角色分开', () => {
    const st = computeStats([
      { role: 'merlin', team: 'good', won: true },
      { role: 'merlin', team: 'good', won: false },
      { role: 'assassin', team: 'evil', won: true },
      { role: 'lancelotGood', team: 'evil', won: true },
    ])
    expect(st.total).toEqual({ games: 4, wins: 3 })
    expect(st.byTeam.good).toEqual({ games: 2, wins: 1 })
    expect(st.byTeam.evil).toEqual({ games: 2, wins: 2 })
    expect(st.byRole.merlin).toEqual({ games: 2, wins: 1 })
    expect(winRate(st.byRole.merlin!)).toBe(0.5)
    expect(st.byRole.percival).toBeUndefined()
    expect(computeStats([]).total).toEqual({ games: 0, wins: 0 })
  })
})
