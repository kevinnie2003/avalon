// 对局：圆桌上点人，底部做当前该做的事
import { useEffect, useState, type ReactNode } from 'react'
import type { MyInfo, PublicGame } from '../../../shared/src/view'
import { go } from '../nav'
import { doAct, send, useRoom } from '../net/room'
import { KEYS, load, store } from '../net/storage'
import { PHASE_TEXT, seatName } from '../text'
import { Bar, Coins, Deal, HoldToReveal, Pips, RoundTable, Sheet, useCountdown, type SeatSpec } from '../ui/kit'
import { EndView } from './EndView'
import { Guide } from './Guide'
import { History } from './History'
import { PopView, usePops } from './Popups'

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export function Game() {
  const view = useRoom((s) => s.view)
  const gameId = useRoom((s) => s.room?.gameId ?? null)
  const { pop, close } = usePops(view, gameId)
  if (!view) return null
  return (
    <>
      {view.game.ended ? <EndView /> : <Play game={view.game} me={view.me} />}
      {pop && <PopView key={pop.id} pop={pop} game={view.game} onClose={close} />}
    </>
  )
}

/** 换阶段后 0.7 秒内底部按钮不接受点击，防止上一步连点落到下一步 */
function useArmed(key: string): boolean {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    setArmed(false)
    const t = window.setTimeout(() => setArmed(true), 700)
    return () => window.clearTimeout(t)
  }, [key])
  return armed
}

function Play({ game, me }: { game: PublicGame; me: MyInfo | null }) {
  const { room, seat, clockOffset } = useRoom()
  const [sheet, setSheet] = useState<null | 'log' | 'timer' | 'more' | 'guide'>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [sword, setSword] = useState<number | null>(null)
  const [target, setTarget] = useState<number | null>(null)
  const [early, setEarly] = useState(false)
  const left = useCountdown(room?.timer?.endsAt, clockOffset)
  const gameId = room?.gameId ?? ''
  const [dealt, setDealt] = useState(() => load<string[]>(KEYS.dealt, []).includes(gameId))
  const finishDeal = () => {
    store(KEYS.dealt, [gameId, ...load<string[]>(KEYS.dealt, []).filter((x) => x !== gameId)].slice(0, 20))
    setDealt(true)
  }
  const amLeader = me?.seat === game.leader && game.phase === 'propose'
  const draft = room?.draft ?? null

  // 换了阶段就清掉本地的选择；轮到我当队长时，从房间里的草稿接着改
  const phaseKey = `${game.phase}-${game.quest}-${game.attempt}`
  useEffect(() => {
    setTarget(null)
    setEarly(false)
    if (amLeader && draft) { setPicked(draft.team); setSword(draft.excalibur) } else { setPicked([]); setSword(null) }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseKey])
  const armed = useArmed(`${phaseKey}-${early}`)

  if (!room) return null
  const isHost = seat !== null && seat === room.hostSeat
  const size = game.questSizes[game.quest]
  const canEarly = me?.role === 'assassin' && game.config.earlyAssassin && game.phase !== 'assassin'

  const updateDraft = (team: number[], ex: number | null) => {
    setPicked(team)
    setSword(ex)
    send({ type: 'draft', team, excalibur: ex })
  }

  /** 现在点座位是在选什么 */
  const choosing: 'team' | 'target' | null =
    early ? 'target'
      : amLeader ? 'team'
        : (game.phase === 'assassin' && me?.role === 'assassin') || (game.phase === 'lady' && me?.seat === game.ladyHolder) || (game.phase === 'excalibur' && me?.seat === game.excalibur) ? 'target'
          : null

  const canTarget = (i: number) => {
    if (!me || i === me.seat) return false
    if (early) return true
    if (game.phase === 'lady') return i !== game.ladyHolder && !game.ladyChecks.some((c) => c.holder === i)
    if (game.phase === 'excalibur') return game.team.includes(i)
    return true
  }

  const tap = (i: number) => {
    if (choosing === 'team') {
      if (picked.includes(i)) updateDraft(picked.filter((x) => x !== i), sword === i ? null : sword)
      else if (picked.length < size) updateDraft([...picked, i].sort((a, b) => a - b), sword)
    } else if (choosing === 'target' && canTarget(i)) {
      setTarget(target === i ? null : i)
    }
  }

  const shownTeam = game.phase === 'propose' ? (amLeader ? picked : draft?.team ?? [])
    : game.phase === 'vote' || game.phase === 'quest' || game.phase === 'excalibur' ? game.team : []
  const swordAt = game.phase === 'propose' ? (amLeader ? sword : draft?.excalibur ?? null) : game.excalibur
  const last = game.proposals[game.proposals.length - 1]
  const showVotes = game.phase === 'propose' && last?.votes && last.quest === game.quest && last.attempt === game.attempt - 1
    ? last.votes
    : game.phase === 'quest' || game.phase === 'excalibur' ? last?.votes ?? null : null
  const killing = early || game.phase === 'assassin'

  const seats: SeatSpec[] = game.names.map((name, i) => {
    const cls: string[] = []
    if (i === me?.seat) cls.push('me')
    if (!room.seats[i]?.online) cls.push('off')
    if (choosing === 'target') {
      if (!canTarget(i)) cls.push('dim')
      else if (target === i) cls.push(killing ? 'target' : 'picked')
    } else if (shownTeam.includes(i)) cls.push(game.phase === 'propose' && !amLeader ? 'draft' : 'picked')
    const items: string[] = []
    if (game.config.lady && i === game.ladyHolder) items.push('湖')
    if (game.config.excalibur && i === swordAt) items.push('剑')
    const mark: SeatSpec['mark'] = showVotes ? (showVotes[i] ? 'yes' : 'no')
      : (game.phase === 'vote' && game.voted[i]) || game.played[i] ? 'wait' : null
    return { name, cls: cls.join(' '), leader: i === game.leader, items, mark }
  })

  const flip = game.quest >= 2 ? game.loyaltyFlips[game.quest - 2] : undefined
  const phaseWord = early ? '刺杀' : game.phase === 'quest' ? '任务' : PHASE_TEXT[game.phase]

  return (
    <>
      <Bar onBack={() => go({ page: 'home' })} title={me && <HoldToReveal me={me} game={game} />} right={
        <>
          <button className={`chip-btn num ${left > 0 && left <= 10 ? 'hot' : ''}`} onClick={() => setSheet('timer')}>{left > 0 ? clock(left) : '计时'}</button>
          <button className="chip-btn" onClick={() => setSheet('log')}>记录</button>
          <button className="icon-btn" onClick={() => setSheet('more')} aria-label="更多">⋯</button>
        </>
      } />

      <RoundTable seats={seats} me={seat} onTap={tap}>
        <Coins game={game} />
        <button className={`phase ${killing ? 'gules' : ''}`} onClick={() => setSheet('guide')} aria-label={`${phaseWord}，看规则`}>{phaseWord}</button>
        {(game.phase === 'propose' || game.phase === 'vote') && <Pips count={game.attempt} />}
        {flip === 'switch' && <span className="note gules">兰斯洛特换边</span>}
      </RoundTable>

      <div className={`dock ${armed ? '' : 'arming'}`}>
        <Dock key={phaseKey} game={game} me={me} draft={draft} picked={picked} sword={sword} setSword={(x) => updateDraft(picked, x)} target={target} early={early} setEarly={setEarly} />
      </div>

      {me && !dealt && <Deal me={me} game={game} onDone={finishDeal} />}

      <Sheet open={sheet === 'log'} onClose={() => setSheet(null)}>
        <History game={game} />
      </Sheet>

      <Sheet open={sheet === 'timer'} onClose={() => setSheet(null)}>
        <div className="pair">
          {[60, 90, 120, 180].map((s) => (
            <button key={s} className="btn num" onClick={() => { send({ type: 'timer', seconds: s }); setSheet(null) }}>{clock(s)}</button>
          ))}
        </div>
        {left > 0 && <button className="btn ghost wide" onClick={() => { send({ type: 'timer', seconds: 0 }); setSheet(null) }}>停止</button>}
      </Sheet>

      <Sheet open={sheet === 'more'} onClose={() => setSheet(null)}>
        {canEarly && <button className="btn gules wide" onClick={() => { setEarly(true); setTarget(null); setSheet(null) }}>提前刺杀</button>}
        {isHost && <button className="btn ghost wide" onClick={() => { if (confirm('结束这局？不记战绩')) send({ type: 'abort' }); setSheet(null) }}>结束这局</button>}
        <button className="btn ghost wide" onClick={() => setSheet('guide')}>规则</button>
        <button className="btn ghost wide" onClick={() => go({ page: 'home' })}>回首页</button>
      </Sheet>

      <Sheet open={sheet === 'guide'} onClose={() => setSheet(null)}>
        <Guide config={game.config} phase={game.phase} />
      </Sheet>
    </>
  )
}

function Dock(props: {
  game: PublicGame; me: MyInfo | null; draft: { team: number[]; excalibur: number | null } | null; picked: number[]; sword: number | null; setSword: (x: number | null) => void
  target: number | null; early: boolean; setEarly: (v: boolean) => void
}) {
  const { game, me, draft, picked, sword, setSword, target, early, setEarly } = props
  const size = game.questSizes[game.quest]
  const who = (s: number | null) => (s === null ? '' : seatName(game.names, s))
  const say = (content: ReactNode) => <div className="say">{content}</div>
  const n = (x: number) => <span className="num">{x}</span>
  const pick = (label: string) => (target !== null ? `${label} ${target + 1}号` : label)
  /** 出牌分两步：先选牌，再确认 */
  const [card, setCard] = useState<boolean | null>(null)

  if (early) {
    return (
      <>
        {say('刺谁？')}
        <div className="pair">
          <button className="btn ghost" onClick={() => setEarly(false)}>取消</button>
          <button className="btn gules" disabled={target === null} onClick={() => doAct({ type: 'assassinate', target: target! })}>{pick('刺杀')}</button>
        </div>
      </>
    )
  }

  switch (game.phase) {
    case 'propose': {
      if (me?.seat !== game.leader) {
        const team = draft?.team ?? []
        return (
          <>
            {say(<>{who(game.leader)} 选人　{n(team.length)} / {n(size)}</>)}
            {team.length > 0 && (
              <div className="pchips center-chips">
                {team.map((x) => <span key={x} className="pchip in"><b className="num">{x + 1}</b>{game.names[x]}{draft?.excalibur === x && <i className="sword">剑</i>}</span>)}
              </div>
            )}
          </>
        )
      }
      const needSword = game.config.excalibur
      const swordOk = !needSword || (sword !== null && picked.includes(sword) && sword !== me.seat)
      return (
        <>
          {say(<>选 {n(picked.length)} / {n(size)}</>)}
          {needSword && picked.some((x) => x !== me.seat) && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <span className="muted">剑</span>
              <div className="toggles">
                {picked.filter((x) => x !== me.seat).map((x) => (
                  <button key={x} className={`toggle num ${sword === x ? 'on rule' : ''}`} onClick={() => setSword(sword === x ? null : x)}>{x + 1}</button>
                ))}
              </div>
            </div>
          )}
          <button className="btn brass tall wide" disabled={picked.length !== size || !swordOk}
            onClick={() => doAct({ type: 'propose', team: picked, excalibur: needSword ? sword : null })}>发车</button>
        </>
      )
    }

    case 'vote': {
      const done = game.voted.filter(Boolean).length
      return (
        <>
          {say(<span className="muted">{n(done)} / {n(game.n)}</span>)}
          {me && (
            <div className="pair">
              <button className={`btn azure tall ${me.vote === true ? 'on' : ''}`} onClick={() => doAct({ type: 'vote', approve: true })}>赞成</button>
              <button className={`btn gules tall ${me.vote === false ? 'on' : ''}`} onClick={() => doAct({ type: 'vote', approve: false })}>反对</button>
            </div>
          )}
        </>
      )
    }

    case 'quest': {
      const done = game.team.filter((x) => game.played[x]).length
      const count = <span className="muted">{n(done)} / {n(game.team.length)}</span>
      if (!me || !game.team.includes(me.seat) || me.card !== null) {
        return say(<>{me?.card != null && <span className={me.card ? 'azure' : 'gules'}>{me.card ? '成功' : '失败'}　</span>}{count}</>)
      }
      return (
        <>
          <div className="pair">
            <button className={`qcard ok ${card === true ? 'on' : ''}`} onClick={() => setCard(true)}>成功</button>
            <button className={`qcard bad ${card === false ? 'on' : ''}`} disabled={me.team === 'good'} onClick={() => setCard(false)}>失败</button>
          </div>
          <button className="btn brass tall wide" disabled={card === null} onClick={() => doAct({ type: 'quest', success: card! })}>
            {card === null ? '选一张牌' : `出${card ? '成功' : '失败'}`}
          </button>
        </>
      )
    }

    case 'excalibur': {
      if (me?.seat !== game.excalibur) return say(`${who(game.excalibur)} 用剑`)
      return (
        <>
          {say('翻谁的牌？')}
          <div className="pair">
            <button className="btn ghost" onClick={() => doAct({ type: 'excalibur', target: null })}>不翻</button>
            <button className="btn brass" disabled={target === null} onClick={() => doAct({ type: 'excalibur', target })}>{pick('翻')}</button>
          </div>
        </>
      )
    }

    case 'lady': {
      if (me?.seat !== game.ladyHolder) return say(`${who(game.ladyHolder)} 查验`)
      return (
        <>
          {say('查谁？')}
          <button className="btn brass tall wide" disabled={target === null} onClick={() => doAct({ type: 'lady', target: target! })}>{pick('查验')}</button>
        </>
      )
    }

    case 'assassin': {
      if (me?.role !== 'assassin') return say('等刺客')
      return (
        <>
          {say('刺谁？')}
          <button className="btn gules tall wide" disabled={target === null} onClick={() => doAct({ type: 'assassinate', target: target! })}>{pick('刺杀')}</button>
        </>
      )
    }
  }
  return null
}
