// 联机的消息格式和 HTTP 接口的数据格式：网页和中转（relay/）共用这一份
import type { GameConfig } from './config'
import type { EndReason, GameAction, LoggedEvent } from './engine'
import type { Role, Team } from './roles'
import type { Stats } from './stats'
import type { GameView } from './view'

export interface SeatInfo {
  taken: boolean
  name: string
  online: boolean
  /** 这个座位的人登录了账号（这局会自动记到他名下） */
  account: boolean
}

export type RoomStatus = 'lobby' | 'playing' | 'ended'

/** 队长还没发车的队伍草稿：大家都能看到，随时在变 */
export interface TeamDraft { team: number[]; excalibur: number | null }

/** 换座位的请求：from 想和 to 换 */
export interface SwapRequest { from: number; to: number }

/** 发言计时：endsAt 是中转的时钟，网页用 serverTime 校准 */
export interface TimerInfo { endsAt: number; seconds: number; seat: number | null }

/** 房间的公开信息：没入座的人也能看 */
export interface RoomInfo {
  code: string
  status: RoomStatus
  seats: SeatInfo[]
  /** 房主坐在几号（从 0 开始），没有房主是 -1 */
  hostSeat: number
  /** 房主选好的配置（对局中是这一局的配置） */
  config: GameConfig
  draft: TeamDraft | null
  swaps: SwapRequest[]
  timer: TimerInfo | null
  /** 这一局的编号（存进战绩用），还没开局是 null */
  gameId: string | null
  serverTime: number
}

// ——— 网页发给中转 ———
export type ClientMessage =
  | { type: 'hello'; seatToken?: string; session?: string }
  | { type: 'ping' }
  /** 登录或退出后告诉房间（null 是退出） */
  | { type: 'auth'; session: string | null }
  /** 坐到一个空座位（开局前随时可以换）；hostToken 是开房间时拿到的，带上就成为房主 */
  | { type: 'claim'; seat: number; name: string; hostToken?: string }
  | { type: 'rename'; name: string }
  | { type: 'leave' }
  /** 想和某个座位的人交换 */
  | { type: 'swap'; seat: number }
  /** 回应别人的交换请求 */
  | { type: 'swapAnswer'; from: number; accept: boolean }
  | { type: 'swapCancel' }
  /** 房主：直接对调两个座位（空座位也行） */
  | { type: 'arrange'; a: number; b: number }
  | { type: 'config'; config: GameConfig }
  | { type: 'start' }
  | { type: 'kick'; seat: number }
  | { type: 'host'; seat: number }
  /** 房主不在线时，其他人可以接过房主 */
  | { type: 'takeHost' }
  /** 房主：中途结束这局（不记战绩） */
  | { type: 'abort' }
  /** 房主：回到大厅准备下一局，座位保留 */
  | { type: 'again' }
  /** 队长改队伍草稿（还没发车，大家实时看到） */
  | { type: 'draft'; team: number[]; excalibur: number | null }
  /** 对局里的操作：发车、投票、出牌、湖中仙女、刺杀…… */
  | { type: 'act'; action: GameAction }
  /** 发言计时：seconds 为 0 是停掉 */
  | { type: 'timer'; seconds: number }

export type ErrorCode = 'no-room' | 'bad-token' | 'seat-taken' | 'bad-seat' | 'not-allowed' | 'bad-action' | 'closed'

// ——— 中转发给网页 ———
export type ServerMessage =
  | { type: 'room'; room: RoomInfo }
  | { type: 'seated'; seat: number; name: string; seatToken: string }
  /** 对局的视图（只含这个座位该看的东西）；没在对局是 null */
  | { type: 'game'; view: GameView | null }
  /** 这局结束了：给没登录的人一个认领码，登录后用它把这局记到自己名下 */
  | { type: 'claimCode'; gameId: string; seat: number; code: string }
  | { type: 'user'; user: UserInfo | null }
  | { type: 'error'; code: ErrorCode; message: string }
  | { type: 'kicked' }
  | { type: 'pong' }

/** 房间号用的字符：去掉了 0 O 1 I L 这些容易看错的 */
export const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const CODE_LENGTH = 4
export const normalizeCode = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH)

export const NAME_MAX = 12
export const cleanName = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)

// ——— HTTP 接口 ———
export interface UserInfo {
  id: string
  /** 自己起的昵称，不是 Google 上的名字 */
  name: string
}

/** Google 登录的结果 */
export interface AuthResult {
  session: string
  user: UserInfo
}

/** 我的一局（列表里的一行） */
export interface GameSummary {
  id: string
  endedAt: number
  players: number
  winner: Team
  reason: EndReason
  seat: number
  name: string
  role: Role
  team: Team
  won: boolean
}

export interface StatsInfo extends Stats {
  recent: GameSummary[]
}

/** 一局的完整记录（只有参加的人能看） */
export interface GameRecord {
  id: string
  startedAt: number
  endedAt: number
  config: GameConfig
  names: string[]
  roles: Role[]
  teams: Team[]
  won: boolean[]
  winner: Team
  reason: EndReason
  rulesVersion: number
  /** 我坐在几号 */
  seat: number
  /** 这局我认领了没有（用认领码看的时候是 false） */
  claimed: boolean
  events: LoggedEvent[]
}

/** Google 登录的客户端 ID（公开的，不是密钥）。Google Cloud 项目 avalon-login */
export const GOOGLE_CLIENT_ID = '277915133475-miv4v305n7i1guh7d8m9jqeiq4t03ob9.apps.googleusercontent.com'
