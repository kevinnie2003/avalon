// 复盘：把一局的事件记录按时间顺序变成一条条中文说明
import type { LoggedEvent } from '../../../shared/src/engine'
import type { GameRecord } from '../../../shared/src/protocol'
import { ROLE_NAME, TEAM_NAME } from '../../../shared/src/roles'
import { END_TEXT, LOYALTY_TEXT, seatList, seatName } from '../text'

export type Tone = 'plain' | 'good' | 'evil' | 'gold'

export interface TimelineItem {
  t: number
  /** 属于第几个任务（开局和结束是 -1） */
  quest: number
  title: string
  detail?: string
  tone: Tone
}

export function timeline(record: Pick<GameRecord, 'names' | 'roles' | 'events'>): TimelineItem[] {
  const { names, roles } = record
  const name = (s: number) => seatName(names, s)
  const out: TimelineItem[] = []
  let quest = 0
  let team: number[] = []
  /** 这个任务每个人出的牌 */
  let cards: Record<number, boolean> = {}
  let flipped: number | null = null

  for (const ev of record.events as LoggedEvent[]) {
    switch (ev.type) {
      case 'setup':
        out.push({
          t: ev.t, quest: -1, tone: 'plain', title: `开局 ${ev.config.players} 人`,
          detail: [`${ev.firstLeader + 1}号 先当队长`, ev.ladyHolder !== null ? `湖在 ${ev.ladyHolder + 1}号` : ''].filter(Boolean).join('，'),
        })
        break
      case 'propose':
        team = ev.team
        out.push({
          t: ev.t, quest, tone: 'plain', title: `${name(ev.leader)} 发车 ${seatList(ev.team)}`,
          detail: ev.excalibur !== null ? `剑给 ${ev.excalibur + 1}号` : undefined,
        })
        break
      case 'voteResult': {
        const no = ev.votes.flatMap((v, i) => (v ? [] : [i]))
        out.push({ t: ev.t, quest, tone: ev.passed ? 'good' : 'evil', title: ev.passed ? '通过' : '否决', detail: no.length ? `反对 ${seatList(no)}` : '全票赞成' })
        if (ev.passed) cards = {}
        break
      }
      case 'questCard':
        cards[ev.seat] = ev.success
        break
      case 'excalibur':
        flipped = ev.target
        out.push({
          t: ev.t, quest, tone: 'gold',
          title: ev.target === null ? `${ev.holder + 1}号 没用剑` : `${ev.holder + 1}号 用剑翻 ${ev.target + 1}号`,
          detail: ev.target !== null && ev.original !== null ? `原牌${ev.original ? '成功' : '失败'}` : undefined,
        })
        break
      case 'questResult': {
        const failed = team.filter((s) => cards[s] === false)
        out.push({
          t: ev.t, quest, tone: ev.success ? 'good' : 'evil',
          title: ev.success ? '任务成功' : `任务失败 ×${ev.fails}`,
          detail: failed.length ? `${seatList(failed)} 出失败${flipped !== null ? '（翻牌前）' : ''}` : undefined,
        })
        quest = ev.quest + 1
        flipped = null
        break
      }
      case 'loyalty':
        out.push({ t: ev.t, quest, tone: 'gold', title: `忠诚卡 ${LOYALTY_TEXT[ev.card]}` })
        break
      case 'lady':
        out.push({ t: ev.t, quest: quest - 1, tone: 'gold', title: `${ev.holder + 1}号 查 ${ev.target + 1}号：${ev.evil ? '坏人' : '好人'}` })
        break
      case 'assassinate':
        out.push({
          t: ev.t, quest: -1, tone: ev.hit ? 'evil' : 'good',
          title: `${ev.early ? '提前' : ''}刺杀 ${name(ev.target)}`,
          detail: ev.hit ? '刺中梅林' : `刺错，是${ROLE_NAME[roles[ev.target]]}`,
        })
        break
      case 'end':
        out.push({ t: ev.t, quest: -1, tone: ev.winner, title: `${TEAM_NAME[ev.winner]}胜`, detail: END_TEXT[ev.reason] })
        break
    }
  }
  return out
}
