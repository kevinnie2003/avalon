// 本机存的东西：localStorage 读写都包一层，存不了（隐私模式）也不影响玩
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function store(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch { /* 存不了就算了 */ }
}

/** 存储键：改名会让大家以前的登录和座位读不到，不要改 */
export const KEYS = {
  session: 'avalon.session',
  user: 'avalon.user',
  name: 'avalon.name',
  /** 每个房间的座位凭证：{ [房间号]: seatToken } */
  seats: 'avalon.seats',
  /** 开过的房间的房主凭证：{ [房间号]: hostToken } */
  hosts: 'avalon.hosts',
  /** 还没认领的对局：ClaimEntry[] */
  claims: 'avalon.claims',
  lastRoom: 'avalon.lastRoom',
  /** 已经发过身份的对局（最近的几局）：string[] */
  dealt: 'avalon.dealt',
} as const
