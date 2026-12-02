// 结束：圆桌上亮出所有身份，下面是谁出了失败、认领、再来一局
import { useState } from 'react'
import { ROLE_NAME, TEAM_NAME } from '../../../shared/src/roles'
import { go } from '../nav'
import { useAccount } from '../net/account'
import { send, useRoom } from '../net/room'
import { END_TEXT } from '../text'
import { Bar, Coins, RoundTable, Sheet, type SeatSpec } from '../ui/kit'
import { History } from './History'

export function EndView() {
  const { room, view, seat, claim } = useRoom()
  const user = useAccount((s) => s.user)
  const claims = useAccount((s) => s.claims)
  const [log, setLog] = useState(false)
  if (!room || !view?.game.ended) return null
  const { game } = view
  const end = game.ended!
  const isHost = seat !== null && seat === room.hostSeat
  const mine = seat !== null ? end.won[seat] : null
  const pending = claim && claims.some((c) => c.gameId === claim.gameId)
  const tone = end.winner === 'good' ? 'azure' : 'gules'

  const seats: SeatSpec[] = game.names.map((name, i) => ({
    name,
    cls: [end.teams[i], i === seat ? 'me' : '', end.assassination?.target === i ? 'target' : ''].join(' '),
    sub: <span className={end.teams[i] === 'evil' ? 'gules' : 'azure'}>{ROLE_NAME[end.roles[i]]}</span>,
    items: end.assassination?.target === i ? ['刺'] : undefined,
  }))
  const hit = end.assassination?.hit ?? false

  return (
    <>
      <Bar onBack={() => go({ page: 'home' })} right={<button className="chip-btn" onClick={() => setLog(true)}>记录</button>} />

      <RoundTable seats={seats} me={seat}>
        <Coins game={game} />
        <div className={`verdict ${tone}`}>{TEAM_NAME[end.winner]}胜</div>
        <span className="note">{END_TEXT[end.reason]}</span>
      </RoundTable>

      <div className="stack">
        <div className="fails">
          {end.quests.map((q) => {
            const failed = q.team.filter((x) => q.cards[x] === false)
            return (
              <div key={q.quest}>
                <span className={`coin sm ${q.success ? 'ok' : 'bad'}`}>{q.quest + 1}</span>
                <span className="grow">{failed.length ? <><span className="gules">{failed.map((x) => `${x + 1}号`).join(' ')}</span> 出失败</> : <span className="faint">全部成功</span>}</span>
                {q.excalibur?.target != null && <span className="faint small">剑翻 {q.excalibur.target + 1}号</span>}
              </div>
            )
          })}
          {end.ladyChecks.map((c, k) => (
            <div key={`l${k}`}>
              <span className="coin sm tag">湖</span>
              <span className="grow">{c.holder + 1}号 查 {c.target + 1}号</span>
              <span className={c.evil ? 'gules' : 'azure'}>{c.evil ? '坏人' : '好人'}</span>
            </div>
          ))}
          {end.assassination && (
            <div>
              <span className="coin sm tag">刺</span>
              <span className="grow">{end.assassination.assassin + 1}号 刺 {end.assassination.target + 1}号</span>
              <span className={hit ? 'gules' : 'azure'}>{hit ? '刺中梅林' : '没刺中'}</span>
            </div>
          )}
        </div>

        {seat !== null && (
          <div className="row between small">
            <span className={mine ? 'brass' : 'muted'}>{mine ? '你赢了' : '你输了'}</span>
            {user
              ? <span className="muted">{pending ? '记录中' : `已记入 ${user.username}`}</span>
              : <button className="text-btn brass" onClick={() => go({ page: 'me' })}>登录记战绩</button>}
            {room.gameId && <button className="text-btn" onClick={() => go({ page: 'game', id: room.gameId! })}>复盘</button>}
          </div>
        )}
      </div>

      <div className="dock">
        {isHost
          ? <button className="btn brass tall wide" onClick={() => send({ type: 'again' })}>再来一局</button>
          : <div className="say faint">等房主</div>}
      </div>

      <Sheet open={log} onClose={() => setLog(false)}>
        <History game={game} />
      </Sheet>
    </>
  )
}
