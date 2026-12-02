// 每个人能看到什么：服务器按座位算好再发，别人的身份、任务牌、查验结果从来不出服务器
import { QUEST_SIZES, failsNeeded, type GameConfig } from './config'
import { canAssassinate, teamOf, type EndReason, type GameState, type LadyRecord, type LoyaltyCard, type Phase, type ProposalRecord, type QuestRecord } from './engine'
import { ROLES, ROLE_TEAM, type Role, type Team } from './roles'

/**
 * 开局时看到的人：
 * - evil：梅林看到的坏人（莫德雷德除外），或者坏人看到的同伴（奥伯伦除外）
 * - merlinOrMorgana：派西维尔看到的两个人，分不清谁是谁
 */
export type KnowTag = 'evil' | 'merlinOrMorgana'
export interface Known { seat: number; tag: KnowTag }

/** 某个座位开局知道谁（只看开局身份，兰斯洛特换边不影响） */
export function knowledge(roles: Role[], seat: number): Known[] {
  const me = roles[seat]
  const out: Known[] = []
  roles.forEach((r, i) => {
    if (i === seat) return
    if (me === 'merlin' && ROLE_TEAM[r] === 'evil' && r !== 'mordred') out.push({ seat: i, tag: 'evil' })
    if (me === 'percival' && (r === 'merlin' || r === 'morgana')) out.push({ seat: i, tag: 'merlinOrMorgana' })
    if (ROLE_TEAM[me] === 'evil' && me !== 'oberon' && ROLE_TEAM[r] === 'evil' && r !== 'oberon') out.push({ seat: i, tag: 'evil' })
  })
  return out
}

/** 公开的一次组队：投票结果要等所有人投完才有 */
export type PublicProposal = ProposalRecord

/** 公开的任务结果：只有失败张数，不说是谁出的 */
export interface PublicQuest {
  quest: number
  leader: number
  team: number[]
  fails: number
  success: boolean
  /** 王者之剑：谁拿着、翻了谁（翻之前是什么牌不公开） */
  excalibur: { holder: number; target: number | null } | null
}

export interface EndInfo {
  winner: Team
  reason: EndReason
  roles: Role[]
  /** 最后的阵营（兰斯洛特换过边的按换边后算） */
  teams: Team[]
  won: boolean[]
  /** 每个任务每个人出的牌（结束后公开） */
  quests: QuestRecord[]
  ladyChecks: LadyRecord[]
  assassination: GameState['assassination']
}

export interface PublicGame {
  config: GameConfig
  names: string[]
  n: number
  phase: Phase
  quest: number
  attempt: number
  leader: number
  firstLeader: number
  /** 发车后的队伍（组队阶段是空的，草稿在房间信息里） */
  team: number[]
  excalibur: number | null
  /** 这次投票谁已经投了（不含投了什么） */
  voted: boolean[]
  /** 这次任务谁已经出牌了 */
  played: boolean[]
  proposals: PublicProposal[]
  quests: PublicQuest[]
  /** 每个任务几个人、要几张失败 */
  questSizes: number[]
  questFails: number[]
  ladyHolder: number | null
  /** 谁查验了谁（结果只有查验的人知道） */
  ladyChecks: { holder: number; target: number }[]
  /** 已经翻开的忠诚卡 */
  loyaltyFlips: LoyaltyCard[]
  /** 好人赢下三个任务后要刺杀 */
  assassinPhase: boolean
  ended: EndInfo | null
}

export interface MyInfo {
  seat: number
  role: Role
  /** 现在的阵营（兰斯洛特换边后会变） */
  team: Team
  knows: Known[]
  /** 这次投票自己投了什么（没投是 null） */
  vote: boolean | null
  /** 这次任务自己出了什么 */
  card: boolean | null
  /** 自己用湖中仙女查验的结果 */
  ladyResults: { target: number; evil: boolean }[]
  /** 自己用王者之剑翻牌时看到的原来的牌 */
  excaliburSeen: { quest: number; target: number; original: boolean }[]
}

export interface GameView {
  game: PublicGame
  /** 旁观（没入座、公共大屏）是 null */
  me: MyInfo | null
}

export function viewFor(s: GameState, seat: number | null): GameView {
  const ended = s.phase === 'ended' && s.winner && s.reason
  const game: PublicGame = {
    // 角色表按固定顺序排，免得从顺序看出座位
    config: { ...s.config, roles: [...s.config.roles].sort((a, b) => ROLES.indexOf(a) - ROLES.indexOf(b)) },
    names: s.names,
    n: s.n,
    phase: s.phase,
    quest: s.quest,
    attempt: s.attempt,
    leader: s.leader,
    firstLeader: s.firstLeader,
    team: s.phase === 'propose' ? [] : s.team,
    excalibur: s.phase === 'propose' ? null : s.excalibur,
    voted: s.votes.map((v) => s.phase === 'vote' && v !== null),
    played: s.cards.map((c) => (s.phase === 'quest' || s.phase === 'excalibur') && c !== null),
    proposals: s.proposals.map((p) => ({ ...p, team: [...p.team], votes: p.votes ? [...p.votes] : null })),
    quests: s.results.map((r) => ({
      quest: r.quest, leader: r.leader, team: [...r.team], fails: r.fails, success: r.success,
      excalibur: r.excalibur ? { holder: r.excalibur.holder, target: r.excalibur.target } : null,
    })),
    questSizes: QUEST_SIZES[s.n],
    questFails: QUEST_SIZES[s.n].map((_, i) => failsNeeded(s.n, i)),
    ladyHolder: s.ladyHolder,
    ladyChecks: s.ladyChecks.map((c) => ({ holder: c.holder, target: c.target })),
    loyaltyFlips: [...s.loyaltyFlips],
    assassinPhase: s.phase === 'assassin' || (!!ended && canAssassinate(s.roles) && s.results.filter((r) => r.success).length >= 3),
    ended: ended ? {
      winner: s.winner!,
      reason: s.reason!,
      roles: [...s.roles],
      teams: s.roles.map((_, i) => teamOf(s, i)),
      won: s.roles.map((_, i) => teamOf(s, i) === s.winner),
      quests: structuredClone(s.results),
      ladyChecks: structuredClone(s.ladyChecks),
      assassination: s.assassination ? { ...s.assassination } : null,
    } : null,
  }
  if (seat === null || !(seat >= 0 && seat < s.n)) return { game, me: null }
  const me: MyInfo = {
    seat,
    role: s.roles[seat],
    team: teamOf(s, seat),
    knows: knowledge(s.roles, seat),
    vote: s.phase === 'vote' ? s.votes[seat] : null,
    card: s.phase === 'quest' || s.phase === 'excalibur' ? s.cards[seat] : null,
    ladyResults: s.ladyChecks.filter((c) => c.holder === seat).map((c) => ({ target: c.target, evil: c.evil })),
    excaliburSeen: [
      ...s.results.map((r) => r.excalibur),
      s.excaliburUse,
    ].flatMap((e, i) => (e && e.holder === seat && e.target !== null && e.original !== null ? [{ quest: i < s.results.length ? s.results[i].quest : s.quest, target: e.target, original: e.original }] : [])),
  }
  return { game, me }
}
