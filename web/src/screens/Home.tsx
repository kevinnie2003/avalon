import { useEffect, useRef, useState } from 'react'
import { MAX_PLAYERS, MIN_PLAYERS } from '../../../shared/src/config'
import { CODE_LENGTH, normalizeCode } from '../../../shared/src/protocol'
import { go } from '../nav'
import { useAccount } from '../net/account'
import { createRoom, lastRoom, roomExists, showError } from '../net/room'

export function Home() {
  const user = useAccount((s) => s.user)
  const claims = useAccount((s) => s.claims)
  const [code, setCode] = useState('')
  const [focused, setFocused] = useState(false)
  const [players, setPlayers] = useState(7)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const last = lastRoom()

  const join = async (c: string) => {
    setBusy(true)
    const ok = await roomExists(c)
    setBusy(false)
    if (ok) go({ page: 'room', code: c })
    else showError(`没有房间 ${c}`)
  }

  // 输满四位直接进
  useEffect(() => { if (code.length === CODE_LENGTH) void join(code) }, [code])

  const open = async () => {
    setBusy(true)
    try {
      go({ page: 'room', code: await createRoom(players) })
    } catch (e) {
      showError(e instanceof Error ? e.message : '开房间失败')
      setBusy(false)
    }
  }

  return (
    <div className="home">
      <div>
        <svg className="emblem" viewBox="0 0 92 92" aria-hidden="true">
          <circle cx="46" cy="46" r="24" fill="#1f3a2c" stroke="#4a3422" strokeWidth="5" />
          <circle cx="46" cy="46" r="18" fill="none" stroke="rgba(241,234,216,0.12)" strokeDasharray="2 3" />
          {Array.from({ length: 7 }, (_, i) => {
            const a = ((90 + (i * 360) / 7) * Math.PI) / 180
            return <circle key={i} cx={46 + 38 * Math.cos(a)} cy={46 + 38 * Math.sin(a)} r="5.5" fill={i === 0 ? '#d6a84e' : '#3a2d21'} stroke="#d6a84e" strokeOpacity={i === 0 ? 1 : 0.45} strokeWidth="1.5" />
          })}
        </svg>
        <h1 className="wordmark">阿瓦隆</h1>
      </div>

      <div className="stack tight">
        <div className="field-label">房间号</div>
        <div className="slots" onClick={() => input.current?.focus()}>
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <div key={i} className={`slot ${focused && i === Math.min(code.length, CODE_LENGTH - 1) ? 'cur' : ''}`}>{code[i] ?? ''}</div>
          ))}
          <input ref={input} aria-label="房间号" inputMode="text" autoComplete="off" autoCapitalize="characters" spellCheck={false}
            maxLength={CODE_LENGTH} value={code} disabled={busy}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onChange={(e) => setCode(normalizeCode(e.target.value))} />
        </div>
      </div>

      <div className="divider">或者</div>

      <div className="row between">
        <div className="stepper">
          <button onClick={() => setPlayers((p) => Math.max(MIN_PLAYERS, p - 1))} disabled={players <= MIN_PLAYERS} aria-label="少一人">−</button>
          <span className="num">{players}</span>
          <button onClick={() => setPlayers((p) => Math.min(MAX_PLAYERS, p + 1))} disabled={players >= MAX_PLAYERS} aria-label="多一人">+</button>
          <span className="muted">人</span>
        </div>
        <button className="btn brass" disabled={busy} onClick={open}>开房间</button>
      </div>

      <div className="spacer" />

      <div className="stack tight">
        {last && <button className="btn ghost wide" onClick={() => go({ page: 'room', code: last })}>回到房间 <span className="num">{last}</span></button>}
        <div className="pair">
          <button className="btn ghost" onClick={() => go({ page: 'guide' })}>怎么玩</button>
          <button className="btn ghost" onClick={() => go({ page: 'me' })}>
            {user ? '战绩' : '登录'}{!user && claims.length > 0 ? `（${claims.length}）` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
