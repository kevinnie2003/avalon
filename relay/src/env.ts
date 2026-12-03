import type { Room } from './room'

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DB: D1Database
  /** 算 Google 账号键的 HMAC 密钥（secret）。没设置时账号功能不可用，对局照常 */
  PEPPER?: string
  /** 只在测试里设：用假公钥代替 Google 的公钥 */
  GOOGLE_JWKS?: string
}
