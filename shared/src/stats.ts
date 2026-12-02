// 战绩统计：从“我玩过的每一局”算总场次、胜率、按阵营和角色分开的胜率
import type { Role, Team } from './roles'

/** 我在一局里的记录（来自 game_players 表） */
export interface PlayRow {
  role: Role
  /** 最后的阵营 */
  team: Team
  won: boolean
}

export interface WinCount { games: number; wins: number }

export interface Stats {
  total: WinCount
  byTeam: Record<Team, WinCount>
  byRole: Partial<Record<Role, WinCount>>
}

export const winRate = (c: WinCount) => (c.games ? c.wins / c.games : 0)

export function computeStats(rows: readonly PlayRow[]): Stats {
  const stats: Stats = { total: { games: 0, wins: 0 }, byTeam: { good: { games: 0, wins: 0 }, evil: { games: 0, wins: 0 } }, byRole: {} }
  for (const r of rows) {
    const add = (c: WinCount) => { c.games += 1; if (r.won) c.wins += 1 }
    add(stats.total)
    if (r.team === 'good' || r.team === 'evil') add(stats.byTeam[r.team])
    add(stats.byRole[r.role] ??= { games: 0, wins: 0 })
  }
  return stats
}
