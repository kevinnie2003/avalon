import { useEffect } from 'react'
import { parse, useHash } from './nav'
import { refreshUser } from './net/account'
import { useRoom } from './net/room'
import { Account } from './screens/Account'
import { GuidePage } from './screens/Guide'
import { Home } from './screens/Home'
import { Replay } from './screens/Replay'
import { RoomPage } from './screens/RoomPage'

export function App() {
  const route = parse(useHash())
  const error = useRoom((s) => s.error)
  useEffect(() => { void refreshUser() }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [route.page])
  return (
    <div className="app">
      {error && <div className="toast" role="alert">{error}</div>}
      {route.page === 'home' && <Home />}
      {route.page === 'room' && <RoomPage code={route.code} />}
      {route.page === 'me' && <Account />}
      {route.page === 'game' && <Replay id={route.id} />}
      {route.page === 'guide' && <GuidePage />}
    </div>
  )
}
