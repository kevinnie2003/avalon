// 登录（只用 Google）；登录后看战绩、改昵称、删除账号
import { useEffect, useRef, useState } from 'react'
import { NAME_MAX, type GameSummary, type StatsInfo } from '../../../shared/src/protocol'
import { ROLES, ROLE_NAME } from '../../../shared/src/roles'
import { go } from '../nav'
import { claimAll, deleteAccount, fetchGames, fetchStats, logout, rename, signInWithGoogle, useAccount } from '../net/account'
import { renderGoogleButton } from '../net/google'
import { showError } from '../net/room'
import { END_TEXT, percent, timeText } from '../text'
import { Bar, Sheet } from '../ui/kit'

const errText = (e: unknown) => (e instanceof Error ? e.message : '出错了')

export function Account() {
  const user = useAccount((s) => s.user)
  return (
    <>
      <Bar title={user?.name} onBack={() => go({ page: 'home' })} right={user ? <button className="text-btn" onClick={() => void logout()}>退出</button> : null} />
      {user ? <Stats /> : <SignIn />}
    </>
  )
}

function SignIn() {
  const claims = useAccount((s) => s.claims)
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'busy' | 'offline'>('loading')

  useEffect(() => {
    if (!box.current) return
    renderGoogleButton(box.current, async (credential) => {
      setState('busy')
      try {
        await signInWithGoogle(credential)
      } catch (e) {
        showError(errText(e))
        setState('ready')
      }
    }).then(() => setState('ready'), () => setState('offline'))
  }, [])

  return (
    <div className="signin">
      <div ref={box} className={`gbtn ${state === 'ready' ? '' : 'hidden'}`} />
      {state === 'loading' && <div className="faint">…</div>}
      {state === 'busy' && <div className="faint">登录中…</div>}
      {state === 'offline' && <div className="muted">连不上 Google，暂时登录不了</div>}
      <div className="small faint">不登录也能玩，登录后记战绩</div>
      {claims.length > 0 && <div className="small brass">登录后记入 {claims.length} 局</div>}
      <a className="small faint" href="./privacy.html">隐私说明</a>
    </div>
  )
}

function NameForm({ onDone }: { onDone: () => void }) {
  const user = useAccount((s) => s.user)
  const [name, setName] = useState(user?.name ?? '')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await rename(name)
      onDone()
    } catch (e) {
      showError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <input className="field" aria-label="昵称" placeholder="昵称" maxLength={NAME_MAX} autoComplete="nickname" value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn brass wide" disabled={busy || !name.trim() || name.trim() === user?.name}>改昵称</button>
    </form>
  )
}

function DeleteForm({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await deleteAccount()
      onDone()
    } catch (e) {
      showError(errText(e))
      setBusy(false)
    }
  }
  return (
    <div className="stack">
      <div className="center">删除后战绩没法找回</div>
      <button className="btn gules wide" disabled={busy} onClick={() => void submit()}>删除账号</button>
    </div>
  )
}

function Stats() {
  const claims = useAccount((s) => s.claims)
  const [stats, setStats] = useState<StatsInfo | null>(null)
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [more, setMore] = useState(true)
  const [sheet, setSheet] = useState<'name' | 'delete' | null>(null)

  useEffect(() => {
    let alive = true
    void (async () => {
      await claimAll()
      try {
        const s = await fetchStats()
        if (alive) setStats(s)
      } catch (e) {
        showError(errText(e))
      }
    })()
    return () => { alive = false }
  }, [claims.length])

  const loadMore = async () => {
    try {
      const list = games ?? []
      const r = await fetchGames(list.length ? list[list.length - 1].endedAt : undefined)
      setGames([...list, ...r.games])
      setMore(r.games.length === 20)
    } catch (e) {
      showError(errText(e))
    }
  }

  if (!stats) return <div className="center faint" style={{ marginTop: '30vh' }}>…</div>
  const list = games ?? stats.recent
  const roles = ROLES.filter((r) => stats.byRole[r])
  const showMore = games ? more : stats.total.games > stats.recent.length

  return (
    <div className="stack">
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="big-num">{percent(stats.total.wins, stats.total.games)}</div>
          <div className="muted small"><span className="num">{stats.total.wins}</span> 胜 <span className="num">{stats.total.games - stats.total.wins}</span> 负</div>
        </div>
      </div>

      <div className="split">
        <div><div className="num azure">{percent(stats.byTeam.good.wins, stats.byTeam.good.games)}</div><div className="small faint">好人 <span className="num">{stats.byTeam.good.games}</span></div></div>
        <div><div className="num gules">{percent(stats.byTeam.evil.wins, stats.byTeam.evil.games)}</div><div className="small faint">坏人 <span className="num">{stats.byTeam.evil.games}</span></div></div>
      </div>

      {roles.length > 0 && (
        <div className="roles-table">
          {roles.map((r) => {
            const c = stats.byRole[r]!
            return (
              <div key={r} className="r">
                <span>{ROLE_NAME[r]}</span>
                <span className="meter"><i style={{ width: `${(c.wins / c.games) * 100}%` }} /></span>
                <span className="num muted" style={{ textAlign: 'right' }}>{c.wins}/{c.games}</span>
              </div>
            )
          })}
        </div>
      )}

      <div>
        {list.map((g) => (
          <button key={g.id} className="game-row" onClick={() => go({ page: 'game', id: g.id })}>
            <span className={`wl ${g.won ? 'w' : 'l'}`}>{g.won ? '胜' : '负'}</span>
            <span className="grow">
              <div><span className={g.team === 'evil' ? 'gules' : 'azure'}>{ROLE_NAME[g.role]}</span> <span className="muted small">{g.players}人</span></div>
              <div className="small faint">{timeText(g.endedAt)}　{END_TEXT[g.reason]}</div>
            </span>
          </button>
        ))}
        {showMore && <button className="text-btn" onClick={loadMore}>更多</button>}
      </div>

      <div className="row">
        <button className="text-btn" onClick={() => setSheet('name')}>改昵称</button>
        <button className="text-btn" onClick={() => setSheet('delete')}>删除账号</button>
      </div>
      <Sheet open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'name' ? <NameForm onDone={() => setSheet(null)} /> : <DeleteForm onDone={() => setSheet(null)} />}
      </Sheet>
    </div>
  )
}
