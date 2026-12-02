// 界面上的中文说法
import type { EndReason, LoyaltyCard, Phase } from '../../shared/src/engine'
import type { KnowTag } from '../../shared/src/view'

export const END_TEXT: Record<EndReason, string> = {
  quests_good: '三个任务成功',
  quests_evil: '三个任务失败',
  rejects: '连续五次组队被否决',
  assassin_hit: '刺客刺中了梅林',
  assassin_miss: '刺客没有刺中梅林',
  early_hit: '刺客提前出手，刺中了梅林',
  early_miss: '刺客提前出手，刺错了人',
}

export const PHASE_TEXT: Record<Phase, string> = {
  propose: '组队',
  vote: '投票',
  quest: '任务',
  excalibur: '王者之剑',
  lady: '湖中仙女',
  assassin: '刺杀',
  ended: '结束',
}

export const KNOW_TEXT: Record<KnowTag, string> = {
  evil: '坏人',
  merlinOrMorgana: '梅林或莫甘娜',
}

export const LOYALTY_TEXT: Record<LoyaltyCard, string> = { stay: '不变', switch: '换边' }

/** “3号 小明” */
export const seatName = (names: string[], seat: number) => `${seat + 1}号 ${names[seat] ?? ''}`.trim()

export const seatList = (seats: number[]) => (seats.length ? seats.map((s) => `${s + 1}`).join('、') + '号' : '没有人')

export const ordinal = (i: number) => `第${'一二三四五'[i] ?? i + 1}个任务`

export function timeText(t: number): string {
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const percent = (wins: number, games: number) => (games ? `${Math.round((wins / games) * 100)}%` : '–')
