// 大厅：围着圆桌选座位、换座位，房主选配置后开局
import { useState } from 'react'
import { NAME_MAX, cleanName } from '../../../shared/src/protocol'
import { go } from '../nav'
import { useAccount } from '../net/account'
import { claimSeat, myName, send, showError, useRoom } from '../net/room'
import { Bar, RoundTable, Sheet } from '../ui/kit'
import { ConfigEditor, ConfigSummary } from './ConfigEditor'
import { Guide } from './Guide'
import { shareRoom } from './RoomPage'

export function Lobby() {
  const { room, seat, status } = useRoom()
  const user = useAccount((s) => s.user)
  const [name, setName] = useState(() => myName() || user?.username || '')
  const [menu, setMenu] = useState<number | null>(null)
  /** 房主调座位：null 没在调，-1 还没点第一个 */
  const [arrange, setArrange] = useState<number | null>(null)
  const [guide, setGuide] = useState(false)
  if (!room) return null
  const isHost = seat !== null && seat === room.hostSeat
  const hostAway = room.hostSeat < 0 || !room.seats[room.hostSeat]?.online
  const incoming = room.swaps.filter((r) => r.to === seat)
  const outgoing = room.swaps.find((r) => r.from === seat)
  const taken = room.seats.filter((s) => s.taken).length
  const full = taken === room.seats.length

  const sit = (i: number) => {
    const n = cleanName(name)
    if (!n) return showError('先填昵称')
    claimSeat(i, n)
  }

  const tap = (i: number) => {
    if (arrange === -1) return setArrange(i)
    if (arrange !== null) {
      if (arrange !== i) send({ type: 'arrange', a: arrange, b: i })
      return setArrange(null)
    }
    const s = room.seats[i]
    if (i === seat) return
    if (!s.taken || (seat === null && !s.online)) return sit(i)
    setMenu(i)
  }

  const seats = room.seats.map((s, i) => ({
    name: s.taken ? s.name : '',
    cls: [!s.taken && 'empty', i === seat && 'me', s.taken && !s.online && 'off', arrange === i && 'picked'].filter(Boolean).join(' '),
    items: i === room.hostSeat ? ['主'] : undefined,
  }))
  const m = menu !== null ? room.seats[menu] : null

  return (
    <>
      <Bar onBack={() => go({ page: 'home' })} right={<><span className={`live ${status === 'online' ? 'on' : ''}`} /><button className="chip-btn" onClick={() => setGuide(true)}>规则</button><button className="chip-btn" onClick={() => void shareRoom(room.code)}>邀请</button></>} />

      <RoundTable seats={seats} me={seat} onTap={tap}>
        <button className="code" onClick={() => void shareRoom(room.code)} aria-label="分享房间">{room.code}</button>
        <span className="note num">{taken} / {room.seats.length}</span>
      </RoundTable>

      <div className="stack">
        {seat === null && (
          <input className="field" maxLength={NAME_MAX} value={name} placeholder="昵称，然后点空座位" aria-label="昵称" onChange={(e) => setName(e.target.value)} />
        )}
        {incoming.map((r) => (
          <div key={r.from} className="note-line">
            <span>{r.from + 1}号 {room.seats[r.from].name} 想和你换座</span>
            <span className="row">
              <button className="btn sm brass" onClick={() => send({ type: 'swapAnswer', from: r.from, accept: true })}>换</button>
              <button className="btn sm ghost" onClick={() => send({ type: 'swapAnswer', from: r.from, accept: false })}>不换</button>
            </span>
          </div>
        ))}
        {outgoing && (
          <div className="note-line">
            <span>等 {outgoing.to + 1}号 同意换座</span>
            <button className="btn sm ghost" onClick={() => send({ type: 'swapCancel' })}>取消</button>
          </div>
        )}
        {arrange !== null && (
          <div className="note-line">
            <span>{arrange < 0 ? '点两个座位对调' : `${arrange + 1}号 和谁对调？`}</span>
            <button className="btn sm ghost" onClick={() => setArrange(null)}>完成</button>
          </div>
        )}

        {isHost ? <ConfigEditor config={room.config} /> : <ConfigSummary config={room.config} />}
      </div>

      <div className="dock">
        {isHost && (
          <button className="btn brass tall wide" disabled={!full} onClick={() => send({ type: 'start' })}>
            {full ? '开局' : `还差 ${room.seats.length - taken} 人`}
          </button>
        )}
        <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
          {isHost && <button className="text-btn" onClick={() => setArrange(-1)}>调座位</button>}
          {seat !== null && !isHost && hostAway && <button className="text-btn" onClick={() => send({ type: 'takeHost' })}>接任房主</button>}
          {seat !== null && <button className="text-btn" onClick={() => send({ type: 'leave' })}>离座</button>}
        </div>
      </div>

      <Sheet open={guide} onClose={() => setGuide(false)}>
        <Guide config={room.config} />
      </Sheet>

      <Sheet open={m !== null} onClose={() => setMenu(null)}>
        {m && menu !== null && (
          <>
            <h3>{menu + 1}号 {m.name}</h3>
            {seat !== null && <button className="btn wide" onClick={() => { send({ type: 'swap', seat: menu }); setMenu(null) }}>和我换座</button>}
            {isHost && <button className="btn wide" onClick={() => { send({ type: 'host', seat: menu }); setMenu(null) }}>让他当房主</button>}
            {isHost && <button className="btn wide gules" onClick={() => { send({ type: 'kick', seat: menu }); setMenu(null) }}>请他离座</button>}
          </>
        )}
      </Sheet>
    </>
  )
}
