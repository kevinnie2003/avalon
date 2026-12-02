// 登录、注册；登录后看战绩、改密码。忘了密码没法找回
import { useEffect, useState } from 'react'
import { PASSWORD_MIN, type GameSummary, type StatsInfo } from '../../../shared/src/protocol'
import { ROLES, ROLE_NAME } from '../../../shared/src/roles'
import { go } from '../nav'
import { changePassword, changeUsername, claimAll, fetchGames, fetchStats, login, logout, register, useAccount } from '../net/account'
import { showError } from '../net/room'
import { END_TEXT, percent, timeText } from '../text'
import { Bar, Sheet } from '../ui/kit'

const errText = (e: unknown) => (e instanceof Error ? e.message : '出错了')

export function Account() {
  const user = useAccount((s) => s.user)
  return (
    <>
      <Bar title={user?.username} onBack={() => go({ page: 'home' })} right={user ? <button className="text-btn" onClick={() => void logout()}>退出</button> : null} />
      {user ? <Stats /> : <AuthForms />}
    </>
  )
}

function AuthForms() {
  const claims = useAccount((s) => s.claims)
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (mode === 'register' && password !== password2) return showError('两次密码不一样')
    setBusy(true)
    try {
      if (mode === 'login') await login(username.trim(), password)
      else await register(username.trim(), password)
    } catch (e) {
      showError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <div className="tabs">
        <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>登录</button>
        <button className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>注册</button>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <input className="field" aria-label="用户名" placeholder="用户名" autoComplete="username" autoCapitalize="off" value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className="field" type="password" aria-label="密码" placeholder={mode === 'login' ? '密码' : `密码，至少 ${PASSWORD_MIN} 位`} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        {mode === 'register' && (
          <input className="field" type="password" aria-label="再输一次" placeholder="再输一次" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
        )}
        <button className="btn brass wide" disabled={busy || !username || !password}>{mode === 'login' ? '登录' : '注册'}</button>
      </form>
      {mode === 'register' && <div className="small faint center">密码忘了找不回，记牢</div>}
      {claims.length > 0 && <div className="small brass center">登录后记入 {claims.length} 局</div>}
    </div>
  )
}

function UsernameForm({ onDone }: { onDone: () => void }) {
  const user = useAccount((s) => s.user)
  const [name, setName] = useState(user?.username ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try {
      await changeUsername(name.trim(), password)
      onDone()
    } catch (e) {
      showError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <input className="field" aria-label="新用户名" placeholder="新用户名" autoComplete="username" autoCapitalize="off" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="field" type="password" aria-label="密码" placeholder="密码" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn brass wide" disabled={busy || !name.trim() || name.trim() === user?.username || !password}>改用户名</button>
      <div className="small faint center">以后用新名字登录</div>
    </form>
  )
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [next2, setNext2] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const submit = async () => {
    if (next !== next2) return showError('两次新密码不一样')
    setBusy(true)
    try {
      await changePassword(old, next)
      setDone(true)
    } catch (e) {
      showError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  if (done) {
    return (
      <div className="stack">
        <div className="center">密码改好了，其他设备要重新登录</div>
        <button className="btn brass wide" onClick={onDone}>好</button>
      </div>
    )
  }
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <input className="field" type="password" aria-label="旧密码" placeholder="旧密码" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />
      <input className="field" type="password" aria-label="新密码" placeholder={`新密码，至少 ${PASSWORD_MIN} 位`} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <input className="field" type="password" aria-label="再输一次" placeholder="再输一次" autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} />
      <button className="btn brass wide" disabled={busy || !old || !next}>改密码</button>
      <div className="small faint center">改完其他设备要重新登录</div>
    </form>
  )
}

function Stats() {
  const claims = useAccount((s) => s.claims)
  const [stats, setStats] = useState<StatsInfo | null>(null)
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [more, setMore] = useState(true)
  const [sheet, setSheet] = useState<'name' | 'password' | null>(null)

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
        <button className="text-btn" onClick={() => setSheet('name')}>改用户名</button>
        <button className="text-btn" onClick={() => setSheet('password')}>改密码</button>
      </div>
      <Sheet open={sheet !== null} onClose={() => setSheet(null)}>
        {sheet === 'name' ? <UsernameForm onDone={() => setSheet(null)} /> : <PasswordForm onDone={() => setSheet(null)} />}
      </Sheet>
    </div>
  )
}
