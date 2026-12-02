import type { Room } from './room'

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DB: D1Database
  /** 密码哈希的 pepper（secret）。没设置时账号功能不可用，对局照常 */
  PEPPER?: string
}
