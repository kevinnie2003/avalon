// 一个房间 = 一个 Durable Object：座位、配置、对局的事件记录都在这里。
// 服务器是裁判：每个操作都用 shared/src/engine.ts 的 act 检查，再按座位算好各自能看的视图（viewFor）发出去。
// 别人的身份、任务牌、查验结果从来不发给不该看的人
import { DurableObject } from 'cloudflare:workers'
import { cleanConfig, defaultConfig, MAX_PLAYERS, MIN_PLAYERS, validateConfig, type GameConfig } from '../../shared/src/config'
import { act, createSetup, fold, type GameAction, type GameState, type LoggedEvent } from '../../shared/src/engine'
import { cleanName, type ClientMessage, type RoomInfo, type RoomStatus, type ServerMessage, type SwapRequest, type TeamDraft, type TimerInfo, type UserInfo } from '../../shared/src/protocol'
import { viewFor } from '../../shared/src/view'
import { userFromToken } from './auth'
import type { Env } from './env'
import { saveGame } from './games'

/** 一天没人动的房间就删掉 */
const EXPIRE_MS = 24 * 60 * 60 * 1000
/** 存档失败时隔多久重试 */
const RETRY_MS = 60 * 1000

interface SeatData {
  token: string | null
  name: string
  userId: string | null
  /** 上一局结束后给这个座位的认领码（下一局开始时清掉） */
  claim?: { gameId: string; code: string }
}

interface RoomData {
  code: string
  hostToken: string
  hostSeat: number
  seats: SeatData[]
  config: GameConfig
  status: RoomStatus
  game: { id: string; startedAt: number; events: LoggedEvent[]; saved: boolean } | null
  draft: TeamDraft | null
  swaps: SwapRequest[]
  timer: TimerInfo | null
  updatedAt: number
}

/** 每条连接自己记着是谁：坐在几号（没入座是 null）、登录的账号 */
interface Who { seat: number | null; user: UserInfo | null }

const emptySeat = (): SeatData => ({ token: null, name: '', userId: null })

export class Room extends DurableObject<Env> {
  private data: RoomData | null | undefined
  private state: GameState | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // 心跳不用叫醒房间
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'))
  }

  private async load(): Promise<RoomData | null> {
    if (this.data === undefined) {
      this.data = (await this.ctx.storage.get<RoomData>('room')) ?? null
      this.state = this.data?.game ? fold(this.data.game.events) : null
    }
    return this.data
  }

  private async save() {
    if (!this.data) return
    this.data.updatedAt = Date.now()
    await this.ctx.storage.put('room', this.data)
    const retry = this.data.game && this.data.status === 'ended' && !this.data.game.saved
    await this.ctx.storage.setAlarm(Date.now() + (retry ? RETRY_MS : EXPIRE_MS))
  }

  /** 新开房间：已经有人用这个房间号就返回 null */
  async init(code: string, players: number): Promise<string | null> {
    if (await this.load()) return null
    const n = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(players) || MIN_PLAYERS))
    const hostToken = crypto.randomUUID()
    this.data = {
      code, hostToken, hostSeat: -1, seats: Array.from({ length: n }, emptySeat), config: defaultConfig(n),
      status: 'lobby', game: null, draft: null, swaps: [], timer: null, updatedAt: Date.now(),
    }
    await this.save()
    return hostToken
  }

  async info(): Promise<RoomInfo | null> {
    const data = await this.load()
    return data ? this.roomInfo(data) : null
  }

  async alarm() {
    const data = await this.load()
    if (!data) return
    if (data.game && data.status === 'ended' && !data.game.saved) await this.persist(data)
    if (Date.now() - data.updatedAt < EXPIRE_MS) {
      await this.save()
      return
    }
    for (const ws of this.sockets()) {
      this.send(ws, { type: 'error', code: 'closed', message: '房间太久没人用，已经关掉了' })
      try { ws.close(1000, 'expired') } catch { /* 已经断了 */ }
    }
    await this.ctx.storage.deleteAll()
    this.data = null
    this.state = null
  }

  async fetch(): Promise<Response> {
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair)
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ seat: null, user: null } satisfies Who)
    return new Response(null, { status: 101, webSocket: client })
  }

  // ——— 连接 ———
  private who(ws: WebSocket): Who {
    return (ws.deserializeAttachment() as Who | null) ?? { seat: null, user: null }
  }

  private setWho(ws: WebSocket, who: Who) {
    ws.serializeAttachment(who)
  }

  private sockets(except?: WebSocket) {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN)
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try { ws.send(JSON.stringify(msg)) } catch { /* 已经断了 */ }
  }

  private error(ws: WebSocket, code: Extract<ServerMessage, { type: 'error' }>['code'], message: string) {
    this.send(ws, { type: 'error', code, message })
  }

  private online(seat: number, except?: WebSocket): boolean {
    return this.sockets(except).some((ws) => this.who(ws).seat === seat)
  }

  private roomInfo(data: RoomData, except?: WebSocket): RoomInfo {
    return {
      code: data.code,
      status: data.status,
      seats: data.seats.map((s, i) => ({ taken: s.token !== null, name: s.name, online: this.online(i, except), account: !!s.userId })),
      hostSeat: data.hostSeat,
      config: data.config,
      draft: data.draft,
      swaps: data.swaps,
      timer: data.timer && data.timer.endsAt > Date.now() ? data.timer : null,
      gameId: data.game?.id ?? null,
      serverTime: Date.now(),
    }
  }

  private gameMsg(seat: number | null): ServerMessage {
    return { type: 'game', view: this.state ? viewFor(this.state, seat) : null }
  }

  /** 房间信息发给所有人；game 为 true 时再给每个人发他自己的对局视图 */
  private broadcast(data: RoomData, game = false, except?: WebSocket) {
    const room: ServerMessage = { type: 'room', room: this.roomInfo(data, except) }
    for (const ws of this.sockets(except)) {
      this.send(ws, room)
      if (game) this.send(ws, this.gameMsg(this.who(ws).seat))
    }
  }

  private sendClaim(data: RoomData, ws: WebSocket, seat: number) {
    const claim = data.seats[seat]?.claim
    if (claim && !data.seats[seat].userId) this.send(ws, { type: 'claimCode', gameId: claim.gameId, seat, code: claim.code })
  }

  /** 告诉这条连接它坐在哪 */
  private seated(data: RoomData, ws: WebSocket, seat: number) {
    const s = data.seats[seat]
    this.setWho(ws, { ...this.who(ws), seat })
    this.send(ws, { type: 'seated', seat, name: s.name, seatToken: s.token! })
    this.send(ws, this.gameMsg(seat))
    this.sendClaim(data, ws, seat)
  }

  /** 把两个座位上的人（可以是空座位）对调，连接、房主跟着人走 */
  private swapSeats(data: RoomData, a: number, b: number) {
    if (a === b) return
    ;[data.seats[a], data.seats[b]] = [data.seats[b], data.seats[a]]
    if (data.hostSeat === a) data.hostSeat = b
    else if (data.hostSeat === b) data.hostSeat = a
    data.swaps = data.swaps.filter((r) => r.from !== a && r.from !== b && r.to !== a && r.to !== b)
    for (const ws of this.sockets()) {
      const w = this.who(ws)
      if (w.seat === a) this.seated(data, ws, b)
      else if (w.seat === b) this.seated(data, ws, a)
    }
  }

  /** 让一个座位空出来；坐在上面的连接变回没入座 */
  private freeSeat(data: RoomData, seat: number, kicked = false) {
    data.seats[seat] = emptySeat()
    data.swaps = data.swaps.filter((r) => r.from !== seat && r.to !== seat)
    for (const ws of this.sockets()) {
      const w = this.who(ws)
      if (w.seat === seat) {
        this.setWho(ws, { ...w, seat: null })
        if (kicked) this.send(ws, { type: 'kicked' })
        this.send(ws, this.gameMsg(null))
      }
    }
    if (data.hostSeat === seat) data.hostSeat = data.seats.findIndex((s) => s.token !== null)
  }

  /** 对局结束：写进 D1，给没登录的座位发认领码。失败了等 alarm 重试 */
  private async persist(data: RoomData) {
    const game = data.game
    const state = this.state
    if (!game || game.saved || !state || state.phase !== 'ended') return
    try {
      const codes = await saveGame(this.env, {
        id: game.id, code: data.code, startedAt: game.startedAt, endedAt: game.events[game.events.length - 1].t,
        state, events: game.events, userIds: data.seats.map((s) => s.userId),
      })
      game.saved = true
      for (const [seat, code] of codes) data.seats[seat].claim = { gameId: game.id, code }
    } catch (e) {
      console.error('save game failed', e instanceof Error ? e.name : 'unknown')
    }
  }

  private isHost(data: RoomData, who: Who) {
    return who.seat !== null && who.seat === data.hostSeat
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > 8_000) return
    let msg: ClientMessage
    try { msg = JSON.parse(raw) as ClientMessage } catch { return }
    if (!msg || typeof msg !== 'object') return
    const data = await this.load()
    if (!data) {
      this.error(ws, 'no-room', '没有这个房间，可能已经关掉或者过期了')
      ws.close(1000, 'no room')
      return
    }
    const who = this.who(ws)
    const lobby = data.status !== 'playing'
    const notHost = () => this.error(ws, 'not-allowed', '只有房主能这样做')

    switch (msg.type) {
      case 'ping':
        this.send(ws, { type: 'pong' })
        return

      case 'hello':
      case 'auth': {
        const session = msg.type === 'hello' ? msg.session : msg.session
        const user = session ? await userFromToken(this.env, session) : null
        this.setWho(ws, { ...who, user })
        this.send(ws, { type: 'user', user })
        let seat = who.seat
        if (msg.type === 'hello' && msg.seatToken) {
          seat = data.seats.findIndex((s) => s.token === msg.seatToken)
          if (seat < 0) {
            seat = null
            this.error(ws, 'bad-token', '你的座位已经被房主调整了，请重新选座位')
          }
        }
        if (seat !== null) {
          // 登录、退出后，这个座位的账号跟着变（这局存档前都可以）
          if (!data.game?.saved && data.seats[seat].userId !== (user?.id ?? null)) {
            data.seats[seat].userId = user?.id ?? null
            await this.save()
          }
          this.seated(data, ws, seat)
        } else {
          this.send(ws, this.gameMsg(null))
        }
        this.broadcast(data)
        return
      }

      case 'claim': {
        const seat = Math.floor(Number(msg.seat))
        if (!(seat >= 0 && seat < data.seats.length)) return this.error(ws, 'bad-seat', '没有这个座位')
        const name = cleanName(msg.name)
        if (!name) return this.error(ws, 'bad-seat', '先填一个昵称')
        if (who.seat === seat) return
        const target = data.seats[seat]
        // 坐回自己的座位：昵称一样、原来那台手机已经不在线（比如换了浏览器、清了缓存）
        const reclaim = target.token !== null && target.name === name && !this.online(seat, ws)
        if (target.token !== null && !reclaim) {
          this.error(ws, 'seat-taken', `${seat + 1}号已经有人了，可以请他和你交换`)
          return
        }
        if (who.seat !== null && (!lobby || reclaim)) return this.error(ws, 'not-allowed', lobby ? `${seat + 1}号已经有人了，可以请他和你交换` : '对局进行中，不能换座位')
        if (!lobby && !reclaim) return this.error(ws, 'not-allowed', '对局进行中，不能换座位')
        if (who.seat !== null) {
          // 换到空座位：人带着自己的数据（昵称、账号、认领码）走
          this.swapSeats(data, who.seat, seat)
          data.seats[seat].name = name
        } else {
          if (!reclaim) data.seats[seat] = { ...emptySeat(), name }
          data.seats[seat].token = crypto.randomUUID()
          if (who.user) {
            for (const s of data.seats) if (s.userId === who.user.id) s.userId = null
            if (!data.game?.saved) data.seats[seat].userId = who.user.id
          }
        }
        if ((msg.hostToken && msg.hostToken === data.hostToken) || data.hostSeat < 0) data.hostSeat = seat
        await this.save()
        this.seated(data, ws, seat)
        this.broadcast(data)
        return
      }

      case 'rename': {
        if (who.seat === null) return
        const name = cleanName(msg.name)
        if (!name || !lobby) return
        data.seats[who.seat].name = name
        await this.save()
        this.send(ws, { type: 'seated', seat: who.seat, name, seatToken: data.seats[who.seat].token! })
        this.broadcast(data)
        return
      }

      case 'leave': {
        if (who.seat === null) return
        if (!lobby) return this.error(ws, 'not-allowed', '对局进行中，不能离开座位')
        this.freeSeat(data, who.seat)
        await this.save()
        this.broadcast(data)
        return
      }

      case 'swap': {
        const to = Math.floor(Number(msg.seat))
        if (who.seat === null || !lobby || !(to >= 0 && to < data.seats.length) || to === who.seat) return
        if (data.seats[to].token === null) return this.error(ws, 'bad-seat', '这个座位是空的，直接坐过去就行')
        data.swaps = [...data.swaps.filter((r) => r.from !== who.seat), { from: who.seat, to }]
        await this.save()
        this.broadcast(data)
        return
      }

      case 'swapCancel': {
        if (who.seat === null) return
        data.swaps = data.swaps.filter((r) => r.from !== who.seat)
        await this.save()
        this.broadcast(data)
        return
      }

      case 'swapAnswer': {
        if (who.seat === null || !lobby) return
        const req = data.swaps.find((r) => r.from === msg.from && r.to === who.seat)
        if (!req) return
        if (msg.accept) this.swapSeats(data, req.from, req.to)
        else data.swaps = data.swaps.filter((r) => r !== req)
        await this.save()
        this.broadcast(data)
        return
      }

      case 'arrange': {
        if (!this.isHost(data, who)) return notHost()
        if (!lobby) return this.error(ws, 'not-allowed', '对局进行中，不能换座位')
        const a = Math.floor(Number(msg.a))
        const b = Math.floor(Number(msg.b))
        if (!(a >= 0 && a < data.seats.length && b >= 0 && b < data.seats.length)) return
        this.swapSeats(data, a, b)
        await this.save()
        this.broadcast(data)
        return
      }

      case 'config': {
        if (!this.isHost(data, who)) return notHost()
        if (!lobby) return this.error(ws, 'not-allowed', '对局进行中，不能改配置')
        const config = cleanConfig(msg.config)
        if (!config) return this.error(ws, 'bad-action', validateConfig(msg.config as GameConfig) ?? '配置不对')
        if (config.players !== data.seats.length) {
          // 人数变少：后面座位上的人挪到前面的空座位；挪不下就不改
          const n = config.players
          const extra = data.seats.map((s, i) => (i >= n && s.token !== null ? i : -1)).filter((i) => i >= 0)
          const empty = data.seats.map((s, i) => (i < n && s.token === null ? i : -1)).filter((i) => i >= 0)
          if (extra.length > empty.length) return this.error(ws, 'bad-action', `已经坐了 ${data.seats.filter((s) => s.token).length} 个人，先请人离开再减人数`)
          extra.forEach((from, k) => this.swapSeats(data, from, empty[k]))
          data.seats = Array.from({ length: n }, (_, i) => data.seats[i] ?? emptySeat())
          data.swaps = data.swaps.filter((r) => r.from < n && r.to < n)
        }
        data.config = config
        await this.save()
        this.broadcast(data)
        return
      }

      case 'start': {
        if (!this.isHost(data, who)) return notHost()
        if (!lobby) return
        const bad = validateConfig(data.config)
        if (bad) return this.error(ws, 'bad-action', bad)
        if (data.seats.some((s) => s.token === null)) return this.error(ws, 'bad-action', '还有空座位')
        const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
        const setup = createSetup(data.config, data.seats.map((s) => s.name), rand)
        const now = Date.now()
        data.game = { id: `${now.toString(36)}-${crypto.randomUUID().slice(0, 8)}`, startedAt: now, events: [{ ...setup, t: now }], saved: false }
        data.status = 'playing'
        data.draft = null
        data.swaps = []
        data.timer = null
        for (const s of data.seats) delete s.claim
        this.state = fold(data.game.events)
        await this.save()
        this.broadcast(data, true)
        return
      }

      case 'draft': {
        // 队长发车前的队伍草稿：只检查座位和人数上限，大家实时看到
        const s = this.state
        if (!s || data.status !== 'playing' || s.phase !== 'propose' || who.seat !== s.leader) return
        const size = s.config.players
        const team = [...new Set((Array.isArray(msg.team) ? msg.team : []).map((x) => Math.floor(Number(x))).filter((x) => x >= 0 && x < size))].slice(0, size)
        const ex = msg.excalibur === null || msg.excalibur === undefined ? null : Math.floor(Number(msg.excalibur))
        data.draft = { team, excalibur: ex !== null && team.includes(ex) ? ex : null }
        await this.save()
        this.broadcast(data)
        return
      }

      case 'act': {
        const s = this.state
        if (!s || !data.game || data.status !== 'playing') return this.error(ws, 'bad-action', '现在没有在进行的对局')
        if (who.seat === null) return this.error(ws, 'not-allowed', '你没有入座')
        const res = act(s, who.seat, msg.action as GameAction)
        if (!res.ok) return this.error(ws, 'bad-action', res.error)
        const now = Date.now()
        data.game.events.push(...res.events.map((e) => ({ ...e, t: now })))
        this.state = res.state
        if (res.state.phase !== 'propose' || res.state.leader !== s.leader || res.state.quest !== s.quest) data.draft = null
        if (res.state.phase === 'ended') {
          data.status = 'ended'
          data.timer = null
          await this.persist(data)
        }
        await this.save()
        this.broadcast(data, true)
        if (res.state.phase === 'ended') {
          for (const x of this.sockets()) {
            const seat = this.who(x).seat
            if (seat !== null) this.sendClaim(data, x, seat)
          }
        }
        return
      }

      case 'timer': {
        if (who.seat === null) return
        const seconds = Math.floor(Number(msg.seconds))
        data.timer = seconds > 0 ? { endsAt: Date.now() + Math.min(600, Math.max(5, seconds)) * 1000, seconds: Math.min(600, Math.max(5, seconds)), seat: who.seat } : null
        await this.save()
        this.broadcast(data)
        return
      }

      case 'kick': {
        if (!this.isHost(data, who)) return notHost()
        if (!lobby) return this.error(ws, 'not-allowed', '对局进行中，不能请人离开')
        const seat = Math.floor(Number(msg.seat))
        if (!(seat >= 0 && seat < data.seats.length) || seat === who.seat) return
        this.freeSeat(data, seat, true)
        await this.save()
        this.broadcast(data)
        return
      }

      case 'host': {
        if (!this.isHost(data, who)) return notHost()
        const seat = Math.floor(Number(msg.seat))
        if (!(seat >= 0 && seat < data.seats.length) || data.seats[seat].token === null) return
        data.hostSeat = seat
        await this.save()
        this.broadcast(data)
        return
      }

      case 'takeHost': {
        if (who.seat === null) return
        if (data.hostSeat >= 0 && this.online(data.hostSeat)) return this.error(ws, 'not-allowed', '房主在线，请他把房主转给你')
        data.hostSeat = who.seat
        await this.save()
        this.broadcast(data)
        return
      }

      case 'abort': {
        if (!this.isHost(data, who)) return notHost()
        if (data.status !== 'playing') return
        data.game = null
        this.state = null
        data.status = 'lobby'
        data.draft = null
        data.timer = null
        await this.save()
        this.broadcast(data, true)
        return
      }

      case 'again': {
        if (!this.isHost(data, who)) return notHost()
        if (data.status !== 'ended') return
        if (data.game && !data.game.saved) await this.persist(data)
        if (data.game && !data.game.saved) return this.error(ws, 'bad-action', '这局还没存好，请稍等一下再开下一局')
        data.game = null
        this.state = null
        data.status = 'lobby'
        data.draft = null
        await this.save()
        this.broadcast(data, true)
        return
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    const data = await this.load()
    if (data) this.broadcast(data, false, ws)
  }

  async webSocketError(ws: WebSocket) {
    const data = await this.load()
    if (data) this.broadcast(data, false, ws)
  }
}
