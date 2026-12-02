// 人数配置：好人坏人数量、每个任务几个人、第几个任务要两张失败
import { REPEATABLE, ROLE_TEAM, type Role } from './roles'

export const MIN_PLAYERS = 5
export const MAX_PLAYERS = 10

/** 标准的好人、坏人数量 */
export const TEAM_SIZE: Record<number, { good: number; evil: number }> = {
  5: { good: 3, evil: 2 },
  6: { good: 4, evil: 2 },
  7: { good: 4, evil: 3 },
  8: { good: 5, evil: 3 },
  9: { good: 6, evil: 3 },
  10: { good: 6, evil: 4 },
}

/** 五个任务各要几个人 */
export const QUEST_SIZES: Record<number, number[]> = {
  5: [2, 3, 2, 3, 3],
  6: [2, 3, 4, 3, 4],
  7: [2, 3, 3, 4, 4],
  8: [3, 4, 4, 5, 5],
  9: [3, 4, 4, 5, 5],
  10: [3, 4, 4, 5, 5],
}

/** 这个任务要几张失败才算失败：7 人以上第 4 个任务要 2 张 */
export function failsNeeded(players: number, quest: number): number {
  return players >= 7 && quest === 3 ? 2 : 1
}

/** 连续几次组队被否决，坏人直接赢 */
export const MAX_REJECTS = 5

export interface GameConfig {
  players: number
  /** 这一局的全部角色（长度等于人数），开局时随机发 */
  roles: Role[]
  /** 湖中仙女：第 2、3、4 个任务后，持有人查验一个人的阵营 */
  lady: boolean
  /** 王者之剑：队长组队时把剑交给一名队员，出牌后他可以翻转另一名队员的牌 */
  excalibur: boolean
  /** 提前刺杀：刺客可以在任务中途随时刺杀，刺中坏人赢，刺错好人赢 */
  earlyAssassin: boolean
}

/** 特殊角色（忠臣、爪牙以外的）按人数补齐成完整的角色表 */
export function fillRoles(players: number, specials: Role[]): Role[] | null {
  const size = TEAM_SIZE[players]
  if (!size) return null
  const good = specials.filter((r) => ROLE_TEAM[r] === 'good' && r !== 'servant')
  const evil = specials.filter((r) => ROLE_TEAM[r] === 'evil' && r !== 'minion')
  if (good.length > size.good || evil.length > size.evil) return null
  return [
    ...good, ...Array<Role>(size.good - good.length).fill('servant'),
    ...evil, ...Array<Role>(size.evil - evil.length).fill('minion'),
  ]
}

/** 每个人数的推荐配置 */
export function defaultConfig(players: number): GameConfig {
  const specials: Role[] = ['merlin', 'percival', 'assassin', 'morgana']
  if (players === 7) specials.push('oberon')
  if (players >= 9) specials.push('mordred')
  if (players === 10) specials.push('oberon')
  return {
    players,
    roles: fillRoles(players, specials) ?? [],
    lady: players >= 7,
    excalibur: false,
    earlyAssassin: false,
  }
}

/** 检查配置，没问题返回 null，有问题返回中文原因 */
export function validateConfig(c: GameConfig): string | null {
  if (!Number.isInteger(c.players) || c.players < MIN_PLAYERS || c.players > MAX_PLAYERS) return `人数要在 ${MIN_PLAYERS} 到 ${MAX_PLAYERS} 之间`
  if (!Array.isArray(c.roles) || c.roles.length !== c.players) return '角色数量和人数对不上'
  if (c.roles.some((r) => !(r in ROLE_TEAM))) return '有不认识的角色'
  const size = TEAM_SIZE[c.players]
  const evil = c.roles.filter((r) => ROLE_TEAM[r] === 'evil').length
  if (evil !== size.evil) return `${c.players} 人局应该有 ${size.good} 个好人、${size.evil} 个坏人`
  for (const r of new Set(c.roles)) {
    if (!REPEATABLE.has(r) && c.roles.filter((x) => x === r).length > 1) return '除了忠臣和爪牙，每个角色只能有一个'
  }
  const has = (r: Role) => c.roles.includes(r)
  if (has('merlin') !== has('assassin')) return '梅林和刺客要一起选'
  if (has('lancelotGood') !== has('lancelotEvil')) return '两个兰斯洛特要一起选'
  if (c.earlyAssassin && !has('assassin')) return '提前刺杀需要有刺客'
  return null
}

/** 用户（房主）发来的配置：只留认识的字段 */
export function cleanConfig(raw: unknown): GameConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<GameConfig>
  const config: GameConfig = {
    players: Math.floor(Number(c.players)),
    roles: Array.isArray(c.roles) ? c.roles.slice(0, MAX_PLAYERS).map((r) => String(r) as Role) : [],
    lady: !!c.lady,
    excalibur: !!c.excalibur,
    earlyAssassin: !!c.earlyAssassin,
  }
  return validateConfig(config) ? null : config
}
