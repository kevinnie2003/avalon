// 通用组件：顶栏、抽屉、圆桌、任务筹码、按住看身份、倒计时
import { useEffect, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { ROLE_NAME, TEAM_NAME } from '../../../shared/src/roles'
import type { MyInfo, PublicGame } from '../../../shared/src/view'
import { KNOW_TEXT } from '../text'

export function Bar({ title, onBack, right }: { title?: ReactNode; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="bar">
      {onBack && <button className="icon-btn" onClick={onBack} aria-label="返回">‹</button>}
      <div className="title">{title}</div>
      {right}
    </div>
  )
}

export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>
  )
}

export const Crown = () => (
  <svg className="crown" viewBox="0 0 22 14" aria-label="队长">
    <path d="M1 12 L3 3 L7.5 7.5 L11 1 L14.5 7.5 L19 3 L21 12 Z" fill="#d6a84e" />
  </svg>
)

export interface SeatSpec {
  name: string
  cls?: string
  leader?: boolean
  /** 右上角：投票结果或者已投 */
  mark?: 'yes' | 'no' | 'wait' | null
  /** 左下、右下的小字（湖、剑、主） */
  items?: string[]
  sub?: ReactNode
  label?: string
}

/** 圆桌：座位按顺时针围一圈，自己坐在最下面 */
export function RoundTable({ seats, me, onTap, children }: { seats: SeatSpec[]; me: number | null; onTap?: (i: number) => void; children?: ReactNode }) {
  const n = seats.length
  const base = me ?? 0
  return (
    <div className="table">
      <div className="top">{children}</div>
      {seats.map((s, i) => {
        const a = ((90 + ((i - base + n) % n) * (360 / n)) * Math.PI) / 180
        const left = 50 + 41 * Math.cos(a)
        const top = 50 + 41 * Math.sin(a)
        return (
          <button key={i} className={`seat ${s.cls ?? ''}`} style={{ left: `${left}%`, top: `${top}%` }} onClick={() => onTap?.(i)} aria-label={s.label ?? `${i + 1}号 ${s.name}`}>
            <span className="token">
              {s.leader && <Crown />}
              {i + 1}
              {s.mark && <span className={`badge tr ${s.mark}`}>{s.mark === 'yes' ? '✓' : s.mark === 'no' ? '✕' : ''}</span>}
              {s.items?.[0] && <span className="badge bl item">{s.items[0]}</span>}
              {s.items?.[1] && <span className="badge br item">{s.items[1]}</span>}
            </span>
            <span className="who">{s.name}</span>
            {s.sub && <span className="sub">{s.sub}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** 五个任务筹码：数字是人数，成功蓝、失败红（写失败张数），当前的描黄铜边 */
export function Coins({ game }: { game: PublicGame }) {
  return (
    <div className="coins">
      {game.questSizes.map((size, i) => {
        const r = game.quests[i]
        const cls = r ? (r.success ? 'ok' : 'bad') : i === game.quest && !game.ended ? 'now' : ''
        return (
          <span key={i} className={`coin ${cls}`} aria-label={`第${i + 1}个任务 ${size}人${r ? (r.success ? ' 成功' : ` 失败${r.fails}张`) : ''}`}>
            {r && !r.success ? r.fails : size}
            {game.questFails[i] > 1 && !r && <span className="two">×2</span>}
          </span>
        )
      })}
    </div>
  )
}

export function Pips({ count }: { count: number }) {
  return (
    <span className="pips" aria-label={`连续否决 ${count} 次`}>
      {[0, 1, 2, 3, 4].map((i) => <span key={i} className={`pip ${i < count ? 'on' : ''}`} />)}
    </span>
  )
}

/** 按住时为 true，松手、失焦、切走就变回 false */
function useHold(): [boolean, (on: boolean) => void] {
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!show) return
    const hide = () => setShow(false)
    window.addEventListener('pointerup', hide)
    window.addEventListener('pointercancel', hide)
    window.addEventListener('blur', hide)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pointerup', hide)
      window.removeEventListener('pointercancel', hide)
      window.removeEventListener('blur', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [show])
  return [show, setShow]
}

const holdProps = (setShow: (on: boolean) => void) => ({
  onPointerDown: (e: PointerEvent) => { e.preventDefault(); setShow(true) },
  onContextMenu: (e: MouseEvent) => e.preventDefault(),
  onKeyDown: (e: KeyboardEvent) => { if (e.key === ' ' || e.key === 'Enter') setShow(true) },
  onKeyUp: () => setShow(false),
})

/** 身份牌正面：阵营、角色、开局看到的人和查验结果 */
function RevealFace({ me, game }: { me: MyInfo; game: PublicGame }) {
  const name = (s: number) => `${s + 1}号 ${game.names[s]}`
  return (
    <div className={`reveal ${me.team}`} onContextMenu={(e) => e.preventDefault()}>
      <div className="side">{TEAM_NAME[me.team]}</div>
      <div className="role">{ROLE_NAME[me.role]}</div>
      {(me.knows.length > 0 || me.ladyResults.length > 0 || me.excaliburSeen.length > 0) && (
        <div className="seen">
          {me.knows.map((k) => <div key={k.seat}><span>{name(k.seat)}</span><b className={k.tag === 'evil' ? 'gules' : 'brass'}>{KNOW_TEXT[k.tag]}</b></div>)}
          {me.ladyResults.map((r) => <div key={`l${r.target}`}><span>{name(r.target)}</span><b className={r.evil ? 'gules' : 'azure'}>查验：{r.evil ? '坏人' : '好人'}</b></div>)}
          {me.excaliburSeen.map((x) => <div key={`x${x.quest}`}><span>{name(x.target)}</span><b className={x.original ? 'azure' : 'gules'}>原牌：{x.original ? '成功' : '失败'}</b></div>)}
        </div>
      )}
    </div>
  )
}

/** 顶栏上的小按钮：按住才显示身份 */
export function HoldToReveal({ me, game }: { me: MyInfo; game: PublicGame }) {
  const [show, setShow] = useHold()
  return (
    <>
      <button className="hold" {...holdProps(setShow)}>按住看身份</button>
      {show && <RevealFace me={me} game={game} />}
    </>
  )
}

/** 开局发身份：盖着的牌，按住翻开，看过一次才能点“记住了” */
export function Deal({ me, game, onDone }: { me: MyInfo; game: PublicGame; onDone: () => void }) {
  const [show, setShow] = useHold()
  const [seen, setSeen] = useState(false)
  useEffect(() => { if (show) setSeen(true) }, [show])
  return (
    <div className="deal">
      <div className="deal-seat"><span className="num">{me.seat + 1}</span>号 {game.names[me.seat]}</div>
      <button className="card-back" {...holdProps(setShow)} aria-label="按住看身份">
        <svg viewBox="0 0 92 92" aria-hidden="true">
          <circle cx="46" cy="46" r="24" fill="none" stroke="#d6a84e" strokeWidth="2" />
          {Array.from({ length: 7 }, (_, i) => {
            const a = ((90 + (i * 360) / 7) * Math.PI) / 180
            return <circle key={i} cx={46 + 36 * Math.cos(a)} cy={46 + 36 * Math.sin(a)} r="4.5" fill="#d6a84e" fillOpacity={i === 0 ? 1 : 0.35} />
          })}
        </svg>
      </button>
      <div className="deal-hint">按住牌看身份，别让旁边的人看到</div>
      <button className="btn brass tall wide" disabled={!seen} onClick={onDone}>记住了</button>
      {show && <RevealFace me={me} game={game} />}
    </div>
  )
}

/** 倒计时（按中转的时钟） */
export function useCountdown(endsAt: number | null | undefined, clockOffset: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!endsAt) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [endsAt])
  if (!endsAt) return 0
  return Math.max(0, Math.ceil((endsAt - (now + clockOffset)) / 1000))
}
