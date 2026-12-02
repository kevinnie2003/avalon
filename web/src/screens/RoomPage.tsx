import { useEffect } from 'react'
import { go, roomLink } from '../nav'
import { joinRoom, leaveRoom, showError, useRoom } from '../net/room'
import { Bar } from '../ui/kit'
import { Game } from './Game'
import { Lobby } from './Lobby'

export async function shareRoom(code: string) {
  const url = roomLink(code)
  try {
    if (navigator.share) await navigator.share({ title: `阿瓦隆 ${code}`, url })
    else {
      await navigator.clipboard.writeText(url)
      showError('链接已复制')
    }
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) showError(`房间号 ${code}`)
  }
}

export function RoomPage({ code }: { code: string }) {
  const { room, status, gone, view } = useRoom()

  useEffect(() => {
    joinRoom(code)
    return () => leaveRoom()
  }, [code])

  if (gone) {
    return (
      <>
        <Bar onBack={() => go({ page: 'home' })} />
        <div className="stack center" style={{ marginTop: '30vh' }}>
          <div className="muted">{gone}</div>
          <button className="btn ghost" onClick={() => go({ page: 'home' })}>回首页</button>
        </div>
      </>
    )
  }
  if (!room) {
    return (
      <>
        <Bar onBack={() => go({ page: 'home' })} />
        <div className="center muted" style={{ marginTop: '30vh' }}>{status === 'offline' ? '重新连接中' : '进入房间'}</div>
      </>
    )
  }
  return room.status === 'lobby' || !view ? <Lobby /> : <Game />
}
