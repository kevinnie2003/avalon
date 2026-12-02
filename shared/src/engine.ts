// 阿瓦隆的规则引擎：全部是纯函数。
// 一局 = 一串事件。apply 把一个事件叠加到局面上，fold 从头算出当前局面；
// act 检查某个座位的操作合不合法，合法就返回要追加的事件（可能连带好几个，比如最后一票投完紧跟着出结果）。
// 随机（发身份、首个队长）不在引擎里做：createSetup 接收一个随机函数，结果写进 setup 事件，复盘时完全重现。
import { MAX_REJECTS, QUEST_SIZES, failsNeeded, type GameConfig } from './config'
import { ROLE_TEAM, type Role, type Team } from './roles'

/** 事件格式的版本：以后只加新的事件类型和可选字段，旧记录永远能读 */
export const EVENTS_VERSION = 1
/** 规则的版本：规则有改动（比如改了某个变体的细节）时加一，存进每局记录 */
export const RULES_VERSION = 1

export type Phase = 'propose' | 'vote' | 'quest' | 'excalibur' | 'lady' | 'assassin' | 'ended'
export type LoyaltyCard = 'stay' | 'switch'
export type EndReason =
  /** 三个任务成功（没有梅林和刺客的局） */
  | 'quests_good'
  /** 三个任务失败 */
  | 'quests_evil'
  /** 连续五次组队被否决 */
  | 'rejects'
  | 'assassin_hit'
  | 'assassin_miss'
  /** 提前刺杀 */
  | 'early_hit'
  | 'early_miss'

export type GameEvent =
  | { type: 'setup'; config: GameConfig; names: string[]; roles: Role[]; firstLeader: number; ladyHolder: number | null; loyaltyDeck: LoyaltyCard[] }
  | { type: 'propose'; leader: number; team: number[]; excalibur: number | null }
  | { type: 'vote'; seat: number; approve: boolean }
  | { type: 'voteResult'; votes: boolean[]; passed: boolean }
  | { type: 'questCard'; seat: number; success: boolean }
  | { type: 'excalibur'; holder: number; target: number | null; original: boolean | null }
  | { type: 'questResult'; quest: number; fails: number; success: boolean }
  | { type: 'loyalty'; quest: number; card: LoyaltyCard }
  | { type: 'lady'; holder: number; target: number; evil: boolean }
  | { type: 'assassinate'; assassin: number; target: number; hit: boolean; early: boolean }
  | { type: 'end'; winner: Team; reason: EndReason }

/** 存下来的事件带时间（毫秒） */
export type LoggedEvent = GameEvent & { t: number }

export type GameAction =
  | { type: 'propose'; team: number[]; excalibur?: number | null }
  | { type: 'vote'; approve: boolean }
  | { type: 'quest'; success: boolean }
  | { type: 'excalibur'; target: number | null }
  | { type: 'lady'; target: number }
  | { type: 'assassinate'; target: number }

export interface ProposalRecord {
  quest: number
  /** 这个任务的第几次组队（从 0 开始） */
  attempt: number
  leader: number
  team: number[]
  excalibur: number | null
  /** 每个座位赞成还是反对；还没投完是 null */
  votes: boolean[] | null
  passed: boolean | null
}

export interface QuestRecord {
  quest: number
  leader: number
  team: number[]
  /** 每个座位出的牌（true 成功），不在队里是 null。只在结束后公开 */
  cards: (boolean | null)[]
  excalibur: { holder: number; target: number | null; original: boolean | null } | null
  fails: number
  success: boolean
}

export interface LadyRecord { holder: number; target: number; evil: boolean }

export interface GameState {
  config: GameConfig
  names: string[]
  roles: Role[]
  n: number
  firstLeader: number
  phase: Phase
  /** 现在是第几个任务（从 0 开始） */
  quest: number
  /** 这个任务已经被否决了几次 */
  attempt: number
  leader: number
  team: number[]
  excalibur: number | null
  votes: (boolean | null)[]
  cards: (boolean | null)[]
  excaliburUse: QuestRecord['excalibur']
  proposals: ProposalRecord[]
  results: QuestRecord[]
  ladyHolder: number | null
  /** 拿过湖中仙女的人（不能再被查验） */
  ladyPrev: number[]
  ladyChecks: LadyRecord[]
  loyaltyDeck: LoyaltyCard[]
  loyaltyFlips: LoyaltyCard[]
  /** 两个兰斯洛特现在是不是换过边 */
  switched: boolean
  assassination: { assassin: number; target: number; hit: boolean; early: boolean } | null
  winner: Team | null
  reason: EndReason | null
}

export const nextSeat = (s: Pick<GameState, 'n'>, seat: number) => (seat + 1) % s.n
export const hasLancelot = (roles: Role[]) => roles.includes('lancelotGood')
export const canAssassinate = (roles: Role[]) => roles.includes('merlin') && roles.includes('assassin')

/** 这个座位现在属于哪一边（兰斯洛特换过边就反过来） */
export function teamOf(s: Pick<GameState, 'roles' | 'switched'>, seat: number): Team {
  const role = s.roles[seat]
  const base = ROLE_TEAM[role]
  if (s.switched && (role === 'lancelotGood' || role === 'lancelotEvil')) return base === 'good' ? 'evil' : 'good'
  return base
}

export const questSize = (s: Pick<GameState, 'n' | 'quest'>) => QUEST_SIZES[s.n][s.quest]
export const successes = (s: GameState) => s.results.filter((r) => r.success).length
export const failures = (s: GameState) => s.results.filter((r) => !r.success).length

function shuffle<T>(list: T[], rand: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 开局：随机发身份、随机首个队长；湖中仙女给首个队长右手边（上一个座位）的人 */
export function createSetup(config: GameConfig, names: string[], rand: () => number): Extract<GameEvent, { type: 'setup' }> {
  const n = config.players
  const roles = shuffle(config.roles, rand)
  const firstLeader = Math.floor(rand() * n) % n
  return {
    type: 'setup',
    config,
    names: names.slice(0, n),
    roles,
    firstLeader,
    ladyHolder: config.lady ? (firstLeader - 1 + n) % n : null,
    loyaltyDeck: hasLancelot(roles) ? shuffle<LoyaltyCard>(['stay', 'stay', 'stay', 'switch', 'switch'], rand) : [],
  }
}

function initial(ev: Extract<GameEvent, { type: 'setup' }>): GameState {
  const n = ev.config.players
  return {
    config: ev.config,
    names: ev.names,
    roles: ev.roles,
    n,
    firstLeader: ev.firstLeader,
    phase: 'propose',
    quest: 0,
    attempt: 0,
    leader: ev.firstLeader,
    team: [],
    excalibur: null,
    votes: Array(n).fill(null),
    cards: Array(n).fill(null),
    excaliburUse: null,
    proposals: [],
    results: [],
    ladyHolder: ev.ladyHolder,
    ladyPrev: ev.ladyHolder === null ? [] : [ev.ladyHolder],
    ladyChecks: [],
    loyaltyDeck: ev.loyaltyDeck,
    loyaltyFlips: [],
    switched: false,
    assassination: null,
    winner: null,
    reason: null,
  }
}

/** 把一个事件叠加到局面上，返回新的局面（不改原来的） */
export function apply(state: GameState | null, ev: GameEvent): GameState {
  if (ev.type === 'setup') return initial(ev)
  if (!state) throw new Error('第一个事件必须是 setup')
  const s = structuredClone(state)
  switch (ev.type) {
    case 'propose': {
      s.team = [...ev.team].sort((a, b) => a - b)
      s.excalibur = ev.excalibur
      s.votes = Array(s.n).fill(null)
      s.proposals.push({ quest: s.quest, attempt: s.attempt, leader: ev.leader, team: s.team, excalibur: ev.excalibur, votes: null, passed: null })
      s.phase = 'vote'
      break
    }
    case 'vote':
      s.votes[ev.seat] = ev.approve
      break
    case 'voteResult': {
      const p = s.proposals[s.proposals.length - 1]
      p.votes = ev.votes
      p.passed = ev.passed
      if (ev.passed) {
        s.cards = Array(s.n).fill(null)
        s.phase = 'quest'
      } else {
        s.attempt += 1
        s.leader = nextSeat(s, s.leader)
        s.team = []
        s.excalibur = null
        s.phase = 'propose'
      }
      break
    }
    case 'questCard': {
      s.cards[ev.seat] = ev.success
      const done = s.team.every((x) => s.cards[x] !== null)
      if (done && s.excalibur !== null) s.phase = 'excalibur'
      break
    }
    case 'excalibur':
      s.excaliburUse = { holder: ev.holder, target: ev.target, original: ev.original }
      break
    case 'questResult': {
      s.results.push({
        quest: ev.quest, leader: s.leader, team: s.team, cards: s.cards,
        excalibur: s.excaliburUse ?? (s.excalibur !== null ? { holder: s.excalibur, target: null, original: null } : null),
        fails: ev.fails, success: ev.success,
      })
      s.quest += 1
      s.attempt = 0
      s.leader = nextSeat(s, s.leader)
      s.team = []
      s.excalibur = null
      s.excaliburUse = null
      s.votes = Array(s.n).fill(null)
      s.cards = Array(s.n).fill(null)
      const ok = successes(s)
      const bad = failures(s)
      if (ok >= 3 && canAssassinate(s.roles)) s.phase = 'assassin'
      else if (ok >= 3 || bad >= 3) s.phase = 'propose'
      else if (s.ladyHolder !== null && ev.quest >= 1 && ev.quest <= 3) s.phase = 'lady'
      else s.phase = 'propose'
      break
    }
    case 'loyalty':
      s.loyaltyFlips.push(ev.card)
      if (ev.card === 'switch') s.switched = !s.switched
      break
    case 'lady':
      s.ladyChecks.push({ holder: ev.holder, target: ev.target, evil: ev.evil })
      s.ladyHolder = ev.target
      s.ladyPrev.push(ev.target)
      s.phase = 'propose'
      break
    case 'assassinate':
      s.assassination = { assassin: ev.assassin, target: ev.target, hit: ev.hit, early: ev.early }
      break
    case 'end':
      s.winner = ev.winner
      s.reason = ev.reason
      s.phase = 'ended'
      break
  }
  return s
}

export function fold(events: readonly GameEvent[]): GameState | null {
  let s: GameState | null = null
  for (const ev of events) s = apply(s, ev)
  return s
}

export type ActResult = { ok: true; events: GameEvent[]; state: GameState } | { ok: false; error: string }

/** 某个座位要做一个操作：合法就返回要追加的事件（和之后的局面），不合法返回原因 */
export function act(state: GameState, seat: number, action: GameAction): ActResult {
  const events: GameEvent[] = []
  let s = state
  const emit = (ev: GameEvent) => { events.push(ev); s = apply(s, ev) }
  const fail = (error: string): ActResult => ({ ok: false, error })
  const validSeat = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < s.n

  if (s.phase === 'ended') return fail('这局已经结束了')
  if (!validSeat(seat)) return fail('你不在这局里')

  // 进入新一轮组队：第 3 个任务起，有兰斯洛特就先翻一张忠诚卡
  const enterPropose = () => {
    if (s.phase !== 'propose' || !hasLancelot(s.roles) || s.quest < 2) return
    if (s.loyaltyFlips.length >= s.quest - 1) return
    emit({ type: 'loyalty', quest: s.quest, card: s.loyaltyDeck[s.quest - 2] ?? 'stay' })
  }
  // 一个任务的牌都出完了（王者之剑也用过了）：算结果、看有没有人赢
  const resolveQuest = () => {
    const cards = [...s.cards]
    const use = s.excaliburUse
    if (use && use.target !== null) cards[use.target] = !cards[use.target]
    const fails = s.team.filter((x) => cards[x] === false).length
    emit({ type: 'questResult', quest: s.quest, fails, success: fails < failsNeeded(s.n, s.quest) })
    if (failures(s) >= 3) return emit({ type: 'end', winner: 'evil', reason: 'quests_evil' })
    if (successes(s) >= 3) {
      if (!canAssassinate(s.roles)) emit({ type: 'end', winner: 'good', reason: 'quests_good' })
      return
    }
    enterPropose()
  }

  switch (action.type) {
    case 'propose': {
      if (s.phase !== 'propose') return fail('现在不是组队的时候')
      if (seat !== s.leader) return fail('只有队长能组队')
      const team = Array.isArray(action.team) ? [...new Set(action.team)] : []
      if (!team.every((x) => validSeat(x))) return fail('队伍里有不存在的座位')
      if (team.length !== questSize(s)) return fail(`这个任务要 ${questSize(s)} 个人`)
      let excalibur: number | null = null
      if (s.config.excalibur) {
        excalibur = action.excalibur ?? null
        if (excalibur === null || !team.includes(excalibur)) return fail('要把王者之剑交给一名队员')
        if (excalibur === seat) return fail('队长不能自己拿王者之剑')
      }
      emit({ type: 'propose', leader: seat, team, excalibur })
      break
    }
    case 'vote': {
      if (s.phase !== 'vote') return fail('现在不是投票的时候')
      // 最后一票落下之前可以改票
      emit({ type: 'vote', seat, approve: !!action.approve })
      if (s.votes.every((v) => v !== null)) {
        const votes = s.votes as boolean[]
        const passed = votes.filter(Boolean).length * 2 > s.n
        emit({ type: 'voteResult', votes, passed })
        // 否决了就换下一个队长重新组队（同一个任务，不翻忠诚卡）；第五次否决坏人直接赢
        if (!passed && s.attempt >= MAX_REJECTS) emit({ type: 'end', winner: 'evil', reason: 'rejects' })
      }
      break
    }
    case 'quest': {
      if (s.phase !== 'quest') return fail('现在不是做任务的时候')
      if (!s.team.includes(seat)) return fail('你不在这次的队伍里')
      if (!action.success && teamOf(s, seat) === 'good') return fail('好人只能出成功')
      emit({ type: 'questCard', seat, success: !!action.success })
      if (s.phase === 'quest' && s.team.every((x) => s.cards[x] !== null)) resolveQuest()
      break
    }
    case 'excalibur': {
      if (s.phase !== 'excalibur') return fail('现在不是用王者之剑的时候')
      if (seat !== s.excalibur) return fail('王者之剑不在你手上')
      const target = action.target ?? null
      if (target !== null && (!s.team.includes(target) || target === seat)) return fail('只能翻转另一名队员的牌')
      emit({ type: 'excalibur', holder: seat, target, original: target === null ? null : s.cards[target] })
      resolveQuest()
      break
    }
    case 'lady': {
      if (s.phase !== 'lady') return fail('现在不是用湖中仙女的时候')
      if (seat !== s.ladyHolder) return fail('湖中仙女不在你手上')
      if (!validSeat(action.target) || action.target === seat) return fail('选一个其他人')
      if (s.ladyPrev.includes(action.target)) return fail('拿过湖中仙女的人不能再被查验')
      emit({ type: 'lady', holder: seat, target: action.target, evil: teamOf(s, action.target) === 'evil' })
      enterPropose()
      break
    }
    case 'assassinate': {
      if (s.roles[seat] !== 'assassin') return fail('只有刺客能刺杀')
      if (!validSeat(action.target) || action.target === seat) return fail('选一个其他人')
      const early = s.phase !== 'assassin'
      if (early && !s.config.earlyAssassin) return fail('现在不是刺杀的时候')
      const hit = s.roles[action.target] === 'merlin'
      emit({ type: 'assassinate', assassin: seat, target: action.target, hit, early })
      if (early) emit({ type: 'end', winner: hit ? 'evil' : 'good', reason: hit ? 'early_hit' : 'early_miss' })
      else emit({ type: 'end', winner: hit ? 'evil' : 'good', reason: hit ? 'assassin_hit' : 'assassin_miss' })
      break
    }
    default:
      return fail('不认识的操作')
  }
  return { ok: true, events, state: s }
}

/** 结束后每个座位是赢是输（按最后的阵营算） */
export function results(s: GameState): boolean[] {
  return s.roles.map((_, i) => s.winner !== null && teamOf(s, i) === s.winner)
}
