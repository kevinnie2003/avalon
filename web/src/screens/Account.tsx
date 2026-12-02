// 登录、注册、找回；登录后看战绩
import { useEffect, useState } from 'react'
import { PASSWORD_MIN, type GameSummary, type StatsInfo } from '../../../shared/src/protocol'
import { ROLES, ROLE_NAME } from '../../../shared/src/roles'
import { go } from '../nav'
import { claimAll, fetchGames, fetchStats, login, logout, newRecoveryCode, recover, register, useAccount } from '../net/account'
import { showError } from '../net/room'
import { END_TEXT, percent, timeText } from '../text'
import { Bar } from '../ui/kit'

const errText = (e: unknown) => (e instanceof Error ? e.message : '出错了')

export function Account() {
  const user = useAccount((s) => s.user)
  const [recovery, setRecovery] = useState('')
  return (
    <>
      <Bar title={user?.username} onBack={() => go({ page: 'home' })} right={user && !recovery ? <button className="text-btn" onClick={() => void logout()}>退出</button> : null} />
      {recovery ? <RecoveryCode code={recovery} onDone={() => setRecovery('')} /> : user ? <Stats onRecovery={setRecovery} /> : <AuthForms onRecovery={setRecovery} />}
    </>
  )
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  return (
    <div className="stack" style={{ marginTop: '12vh' }}>
      <div className="field-label">恢复码，只显示这一次</div>
      <div className="code-box">{code}</div>
      <div className="small faint">忘记密码时用它重设</div>
      <button className="btn brass wide" onClick={onDone}>存好了</button>
    </div>
  )
}

function AuthForms({ onRecovery }: { onRecovery: (code: string) => void }) {
  const claims = useAccount((s) => s.claims)
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (mode !== 'login' && password !== password2) return showError('两次密码不一样')
    setBusy(true)
    try {
      if (mode === 'login') await login(username.trim(), password)
      else if (mode === 'register') onRecovery(await register(username.trim(), password))
      else onRecovery(await recover(username.trim(), code, password))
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
        <button className={mode === 'recover' ? 'on' : ''} onClick={() => setMode('recover')}>找回</button>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <input className="field" aria-label="用户名" placeholder="用户名" autoComplete="username" autoCapitalize="off" value={username} onChange={(e) => setUsername(e.target.value)} />
        {mode === 'recover' && (
          <input className="field num" aria-label="恢复码" placeholder="恢复码" autoComplete="off" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} />
        )}
        <input className="field" type="password" aria-label="密码" placeholder={mode === 'login' ? '密码' : `新密码，至少 ${PASSWORD_MIN} 位`} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        {mode !== 'login' && (
          <input className="field" type="password" aria-label="再输一次" placeholder="再输一次" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
        )}
        <button className="btn brass wide" disabled={busy || !username || !password}>{mode === 'login' ? '登录' : mode === 'register' ? '注册' : '重设密码'}</button>
      </form>
      {claims.length > 0 && <div className="small brass center">登录后记入 {claims.length} 局</div>}
    </div>
  )
}

function Stats({ onRecovery }: { onRecovery: (code: string) => void }) {
  const claims = useAccount((s) => s.claims)
  const [stats, setStats] = useState<StatsInfo | null>(null)
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [more, setMore] = useState(true)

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

  const changeRecovery = async () => {
    const pw = prompt('输入密码')
    if (!pw) return
    try {
      onRecovery(await newRecoveryCode(pw))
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

      <button className="text-btn" style={{ alignSelf: 'flex-start' }} onClick={changeRecovery}>换恢复码</button>
    </div>
  )
}
