// 结果弹窗：投票结果、任务结果、湖中仙女、忠诚卡。按视图的变化找出新发生的事，排队一个一个弹
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LoyaltyCard } from '../../../shared/src/engine'
import type { GameView, PublicGame, PublicProposal, PublicQuest } from '../../../shared/src/view'

export type Pop =
  | { id: number; kind: 'vote'; p: PublicProposal }
  | { id: number; kind: 'quest'; q: PublicQuest; p: PublicProposal | null; seen: { target: number; original: boolean } | null }
  | { id: number; kind: 'lady'; holder: number; target: number; evil: boolean | null }
  | { id: number; kind: 'loyalty'; card: LoyaltyCard }

interface Counts { votes: number; quests: number; lady: number; loyalty: number }

const countsOf = (g: PublicGame): Counts => ({
  votes: g.proposals.filter((p) => p.votes).length,
  quests: g.quests.length,
  lady: g.ladyChecks.length,
  loyalty: g.loyaltyFlips.length,
})

/** 进房间时已经发生的事不弹，只弹之后新发生的 */
export function usePops(view: GameView | null, gameId: string | null) {
  const [queue, setQueue] = useState<Pop[]>([])
  const last = useRef<{ gameId: string | null; counts: Counts } | null>(null)
  const nextId = useRef(1)

  useEffect(() => {
    if (!view) return
    const g = view.game
    const counts = countsOf(g)
    const prev = last.current
    last.current = { gameId, counts }
    if (!prev || prev.gameId !== gameId) { setQueue([]); return }
    const add: Pop[] = []
    const id = () => nextId.current++
    const resolved = g.proposals.filter((p) => p.votes)
    for (let i = prev.counts.votes; i < counts.votes; i++) add.push({ id: id(), kind: 'vote', p: resolved[i] })
    for (let i = prev.counts.quests; i < counts.quests; i++) {
      const q = g.quests[i]
      const p = g.proposals.find((x) => x.quest === q.quest && x.passed) ?? null
      const seen = view.me?.excaliburSeen.find((x) => x.quest === q.quest)
      add.push({ id: id(), kind: 'quest', q, p, seen: seen ? { target: seen.target, original: seen.original } : null })
    }
    for (let i = prev.counts.lady; i < counts.lady; i++) {
      const c = g.ladyChecks[i]
      const mine = view.me && c.holder === view.me.seat ? view.me.ladyResults.find((r) => r.target === c.target) : undefined
      add.push({ id: id(), kind: 'lady', holder: c.holder, target: c.target, evil: mine ? mine.evil : null })
    }
    for (let i = prev.counts.loyalty; i < counts.loyalty; i++) add.push({ id: id(), kind: 'loyalty', card: g.loyaltyFlips[i] })
    if (add.length) setQueue((q) => [...q, ...add])
  }, [view, gameId])

  return { pop: queue[0] ?? null, close: () => setQueue((q) => q.slice(1)) }
}

/** 弹出后 0.7 秒内点了不算，免得连点把它关掉；有的过几秒自己关 */
export function PopView({ pop, game, onClose }: { pop: Pop; game: PublicGame; onClose: () => void }) {
  const [armed, setArmed] = useState(false)
  const auto = pop.kind === 'vote' || pop.kind === 'loyalty' || (pop.kind === 'lady' && pop.evil === null)
  useEffect(() => {
    setArmed(false)
    const a = window.setTimeout(() => setArmed(true), 700)
    const b = auto ? window.setTimeout(onClose, 3500) : 0
    return () => { window.clearTimeout(a); window.clearTimeout(b) }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [pop.id])
  const close = () => { if (armed) onClose() }

  const chips = (seats: number[], cls = '') => seats.length
    ? <div className="pchips">{seats.map((s) => <span key={s} className={`pchip ${cls}`}><b className="num">{s + 1}</b>{game.names[s]}</span>)}</div>
    : <span className="faint">—</span>
  const row = (label: ReactNode, body: ReactNode) => <div className="prow"><span className="k">{label}</span>{body}</div>
  const votes = (p: PublicProposal) => {
    const yes = p.votes!.flatMap((v, i) => (v ? [i] : []))
    const no = p.votes!.flatMap((v, i) => (v ? [] : [i]))
    return <>{row(<span className="azure">赞成</span>, chips(yes))}{row(<span className="gules">反对</span>, chips(no))}</>
  }

  let body: ReactNode
  let tone = ''
  switch (pop.kind) {
    case 'vote': {
      const { p } = pop
      tone = p.passed ? 'good' : 'evil'
      body = (
        <>
          <div className="psub">第 {p.quest + 1} 个任务　第 {p.attempt + 1} 次组队</div>
          <div className="ptitle">{p.passed ? '通过' : '否决'}</div>
          {row('队长', chips([p.leader]))}
          {row('队伍', chips(p.team, 'in'))}
          {votes(p)}
          {!p.passed && p.attempt >= 2 && <div className="pnote gules">已连续否决 {p.attempt + 1} 次，第 5 次坏人直接赢</div>}
        </>
      )
      break
    }
    case 'quest': {
      const { q, p, seen } = pop
      tone = q.success ? 'good' : 'evil'
      const ok = q.team.length - q.fails
      body = (
        <>
          <div className="psub">第 {q.quest + 1} 个任务</div>
          <div className="ptitle">{q.success ? '任务成功' : '任务失败'}</div>
          <div className="pcards">
            {Array.from({ length: ok }, (_, i) => <span key={`o${i}`} className="mcard ok">成功</span>)}
            {Array.from({ length: q.fails }, (_, i) => <span key={`f${i}`} className="mcard bad">失败</span>)}
          </div>
          {row('队伍', chips(q.team, 'in'))}
          {p && votes(p)}
          {q.excalibur?.target != null && <div className="pnote brass">{q.excalibur.holder + 1}号 用剑翻了 {q.excalibur.target + 1}号 的牌</div>}
          {seen && <div className="pnote">你看到 {seen.target + 1}号 原来出的是 <b className={seen.original ? 'azure' : 'gules'}>{seen.original ? '成功' : '失败'}</b></div>}
        </>
      )
      break
    }
    case 'lady': {
      if (pop.evil === null) {
        body = (
          <>
            <div className="psub">湖中仙女</div>
            <div className="ptitle small-t">{pop.holder + 1}号 查验了 {pop.target + 1}号</div>
            <div className="pnote">仙女交给 {pop.target + 1}号 {game.names[pop.target]}</div>
          </>
        )
      } else {
        tone = pop.evil ? 'evil' : 'good'
        body = (
          <>
            <div className="psub">湖中仙女　只有你能看到</div>
            <div className="pwho"><b className="num">{pop.target + 1}</b>号 {game.names[pop.target]}</div>
            <div className="ptitle">{pop.evil ? '坏人' : '好人'}</div>
          </>
        )
      }
      break
    }
    case 'loyalty':
      tone = pop.card === 'switch' ? 'evil' : ''
      body = (
        <>
          <div className="psub">忠诚卡</div>
          <div className="ptitle small-t">{pop.card === 'switch' ? '兰斯洛特换边' : '不变'}</div>
        </>
      )
      break
  }

  return (
    <div className="pop-bg" onClick={close}>
      <div className={`pop ${tone}`} onClick={(e) => e.stopPropagation()}>
        {body}
        <button className={`btn wide ${armed ? '' : 'arming'}`} onClick={close}>知道了</button>
      </div>
    </div>
  )
}
