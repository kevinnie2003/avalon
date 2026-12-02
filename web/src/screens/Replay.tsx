// 复盘：一局从头到尾按时间顺序
import { useEffect, useState } from 'react'
import type { GameRecord } from '../../../shared/src/protocol'
import { ROLE_NAME, TEAM_NAME } from '../../../shared/src/roles'
import { go } from '../nav'
import { fetchGame, useAccount } from '../net/account'
import { timeline } from '../replay/timeline'
import { END_TEXT, timeText } from '../text'
import { Bar } from '../ui/kit'

export function Replay({ id }: { id: string }) {
  const session = useAccount((s) => s.session)
  const [record, setRecord] = useState<GameRecord | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setError('')
    fetchGame(id).then((r) => { if (alive) setRecord(r) }, (e: unknown) => { if (alive) setError(e instanceof Error ? e.message : '读取失败') })
    return () => { alive = false }
  }, [id, session])

  const back = () => (history.length > 1 ? history.back() : go({ page: 'me' }))

  if (error || !record) {
    return (
      <>
        <Bar onBack={back} />
        <div className="stack center" style={{ marginTop: '30vh' }}>
          <div className={error ? 'muted' : 'faint'}>{error || '…'}</div>
          {error && !session && <button className="btn brass" onClick={() => go({ page: 'me' })}>登录</button>}
        </div>
      </>
    )
  }

  const items = timeline(record)
  const won = record.won[record.seat]
  let lastQuest = -2

  return (
    <>
      <Bar onBack={back} title={<span className="small muted">{timeText(record.endedAt)}</span>} />
      <div className="stack">
        <div>
          <div className={`verdict ${record.winner === 'good' ? 'azure' : 'gules'}`} style={{ paddingLeft: 0 }}>{TEAM_NAME[record.winner]}胜</div>
          <div className="muted small">{END_TEXT[record.reason]}　<span className={won ? 'brass' : ''}>{record.seat + 1}号 {ROLE_NAME[record.roles[record.seat]]} {won ? '胜' : '负'}</span></div>
        </div>

        <div className="toggles">
          {record.names.map((n, i) => (
            <span key={i} className={`toggle on ${record.teams[i] === 'evil' ? 'evil' : 'good'}`}>
              <span className="num">{i + 1}</span> {n} <span className="muted">{ROLE_NAME[record.roles[i]]}</span>
            </span>
          ))}
        </div>

        <div className="timeline">
          {items.map((it, k) => {
            const head = it.quest >= 0 && it.quest !== lastQuest ? <div className="qhead num">{it.quest + 1}</div> : null
            if (it.quest >= 0) lastQuest = it.quest
            return (
              <div key={k}>
                {head}
                <div className={`tl ${it.tone}`}>
                  <i />
                  <div>
                    <div className="t">{it.title}</div>
                    {it.detail && <div className="d">{it.detail}</div>}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
