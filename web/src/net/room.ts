// 房间：连上中转、记下房间信息、自己的座位和对局视图
import { create } from 'zustand'
import type { ClientMessage, RoomInfo, ServerMessage } from '../../../shared/src/protocol'
import type { GameAction } from '../../../shared/src/engine'
import type { GameView } from '../../../shared/src/view'
import { addClaim, useAccount } from './account'
import { RoomSocket, request, type SocketStatus } from './relay'
import { KEYS, load, store } from './storage'

interface RoomState {
  code: string
  status: SocketStatus | 'off'
  room: RoomInfo | null
  seat: number | null
  view: GameView | null
  /** 中转的时钟比本机快多少毫秒（计时用） */
  clockOffset: number
  /** 这局结束后我的认领码（没登录时） */
  claim: { gameId: string; seat: number; code: string } | null
  error: string
  /** 房间不存在、过期 */
  gone: string
}

export const useRoom = create<RoomState>(() => ({ code: '', status: 'off', room: null, seat: null, view: null, clockOffset: 0, claim: null, error: '', gone: '' }))
const set = (patch: Partial<RoomState>) => useRoom.setState(patch)

let socket: RoomSocket | null = null
let errorTimer = 0

const seatTokens = () => load<Record<string, string>>(KEYS.seats, {})
const hostTokens = () => load<Record<string, string>>(KEYS.hosts, {})
function saveSeatToken(code: string, token: string | null) {
  const all = seatTokens()
  if (token) all[code] = token
  else delete all[code]
  // 只留最近几个房间
  store(KEYS.seats, Object.fromEntries(Object.entries(all).slice(-10)))
}

export const myName = () => load<string>(KEYS.name, '')
export const saveName = (name: string) => store(KEYS.name, name)
export const lastRoom = () => load<string>(KEYS.lastRoom, '')

export function showError(message: string) {
  set({ error: message })
  window.clearTimeout(errorTimer)
  errorTimer = window.setTimeout(() => set({ error: '' }), 3500)
}

function onMessage(msg: ServerMessage) {
  const code = useRoom.getState().code
  switch (msg.type) {
    case 'room':
      set({ room: msg.room, clockOffset: msg.room.serverTime - Date.now(), gone: '' })
      return
    case 'seated':
      saveSeatToken(code, msg.seatToken)
      saveName(msg.name)
      set({ seat: msg.seat })
      return
    case 'game':
      set({ view: msg.view, ...(msg.view ? {} : { claim: null }) })
      return
    case 'claimCode':
      set({ claim: { gameId: msg.gameId, seat: msg.seat, code: msg.code } })
      addClaim({ gameId: msg.gameId, seat: msg.seat, code: msg.code, name: useRoom.getState().room?.seats[msg.seat]?.name ?? '', at: Date.now() })
      return
    case 'kicked':
      saveSeatToken(code, null)
      set({ seat: null })
      showError('房主请你离开了座位')
      return
    case 'error':
      if (msg.code === 'no-room' || msg.code === 'closed') {
        set({ gone: msg.message })
        leaveRoom(true)
        return
      }
      if (msg.code === 'bad-token') {
        saveSeatToken(code, null)
        set({ seat: null })
      }
      showError(msg.message)
      return
  }
}

export function joinRoom(code: string) {
  if (socket && useRoom.getState().code === code) return
  socket?.stop()
  set({ code, status: 'connecting', room: null, seat: null, view: null, claim: null, error: '', gone: '' })
  store(KEYS.lastRoom, code)
  socket = new RoomSocket(
    code,
    () => ({ type: 'hello', seatToken: seatTokens()[code], session: useAccount.getState().session ?? undefined }),
    onMessage,
    (status) => set({ status }),
  )
}

/** 离开房间页面（不让出座位，回来还能接着玩） */
export function leaveRoom(forget = false) {
  if (forget) {
    const code = useRoom.getState().code
    saveSeatToken(code, null)
    if (load<string>(KEYS.lastRoom, '') === code) store(KEYS.lastRoom, null)
  }
  socket?.stop()
  socket = null
  set({ status: 'off' })
}

export function send(msg: ClientMessage): boolean {
  if (socket?.send(msg)) return true
  showError('还没连上，稍等一下再试')
  return false
}

export const doAct = (action: GameAction) => send({ type: 'act', action })

export function claimSeat(seat: number, name: string) {
  const code = useRoom.getState().code
  saveName(name)
  send({ type: 'claim', seat, name, hostToken: hostTokens()[code] })
}

export async function createRoom(players: number): Promise<string> {
  const r = await request<{ code: string; hostToken: string }>('/rooms', { body: { players } })
  store(KEYS.hosts, Object.fromEntries([...Object.entries(hostTokens()), [r.code, r.hostToken]].slice(-10)))
  return r.code
}

export const roomExists = (code: string) => request<RoomInfo>(`/rooms/${encodeURIComponent(code)}`).then(() => true, () => false)

// 登录、退出后告诉房间
let lastSession = useAccount.getState().session
useAccount.subscribe((s) => {
  if (s.session === lastSession) return
  lastSession = s.session
  socket?.send({ type: 'auth', session: s.session })
})
