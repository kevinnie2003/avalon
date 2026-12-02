// 账号：登录状态、注册登录、认领、战绩和复盘的请求
import { create } from 'zustand'
import type { AuthResult, GameRecord, GameSummary, StatsInfo, UserInfo } from '../../../shared/src/protocol'
import { RelayError, request } from './relay'
import { KEYS, load, store } from './storage'

/** 没登录时玩的一局：结束后拿到的认领码，登录后自动认领 */
export interface ClaimEntry { gameId: string; seat: number; code: string; name: string; at: number }

interface AccountState {
  session: string | null
  user: UserInfo | null
  claims: ClaimEntry[]
}

export const useAccount = create<AccountState>(() => ({
  session: load<string | null>(KEYS.session, null),
  user: load<UserInfo | null>(KEYS.user, null),
  claims: load<ClaimEntry[]>(KEYS.claims, []).filter((c) => Date.now() - c.at < 30 * 86_400_000),
}))

const set = (patch: Partial<AccountState>) => {
  useAccount.setState(patch)
  const s = useAccount.getState()
  store(KEYS.session, s.session)
  store(KEYS.user, s.user)
  store(KEYS.claims, s.claims)
}

const session = () => useAccount.getState().session

function signedIn(r: AuthResult) {
  set({ session: r.session, user: r.user })
  void claimAll()
}

export async function register(username: string, password: string) {
  signedIn(await request<AuthResult>('/auth/register', { body: { username, password } }))
}

export async function login(username: string, password: string) {
  signedIn(await request<AuthResult>('/auth/login', { body: { username, password } }))
}

/** 改密码：要旧密码，改完其他设备都要重新登录 */
export async function changePassword(password: string, newPassword: string) {
  await request<{ ok: true }>('/auth/password', { body: { password, newPassword }, session: session() })
}

/** 改用户名：要密码，战绩跟着账号走 */
export async function changeUsername(username: string, password: string) {
  const r = await request<{ user: UserInfo }>('/auth/username', { body: { username, password }, session: session() })
  set({ user: r.user })
}

export async function logout() {
  const s = session()
  set({ session: null, user: null })
  if (s) await request('/auth/logout', { body: {}, session: s }).catch(() => {})
}

/** 打开页面时确认登录还有效（过期了就退出） */
export async function refreshUser() {
  const s = session()
  if (!s) return
  try {
    const r = await request<{ user: UserInfo }>('/auth/me', { session: s })
    set({ user: r.user })
  } catch (e) {
    if (e instanceof RelayError && e.status === 401) set({ session: null, user: null })
  }
}

export function addClaim(c: ClaimEntry) {
  const claims = useAccount.getState().claims.filter((x) => x.gameId !== c.gameId)
  set({ claims: [c, ...claims].slice(0, 50) })
  if (session()) void claimAll()
}

/** 把本机存的认领码都认领掉；成功或者已经失效的从列表里去掉。返回认领成功的局数。同一时间只跑一次 */
let claiming: Promise<number> | null = null
export function claimAll(): Promise<number> {
  claiming ??= claimAllOnce().finally(() => { claiming = null })
  return claiming
}

async function claimAllOnce(): Promise<number> {
  const s = session()
  if (!s) return 0
  let ok = 0
  for (const c of [...useAccount.getState().claims]) {
    try {
      await request(`/games/${encodeURIComponent(c.gameId)}/claim`, { body: { seat: c.seat, code: c.code }, session: s })
      ok++
    } catch (e) {
      // 网络问题留着下次再试；其他（码失效、已认领）就不留了
      if (!(e instanceof RelayError) || e.status === 0 || e.status >= 500) continue
    }
    set({ claims: useAccount.getState().claims.filter((x) => x.gameId !== c.gameId) })
  }
  return ok
}

/** 登录失效（过期、在别的设备改了密码）就回到没登录 */
async function signedInOnly<T>(p: Promise<T>): Promise<T> {
  try {
    return await p
  } catch (e) {
    if (e instanceof RelayError && e.status === 401) set({ session: null, user: null })
    throw e
  }
}

export const fetchStats = () => signedInOnly(request<StatsInfo>('/me/stats', { session: session() }))

export const fetchGames = (before?: number) =>
  signedInOnly(request<{ games: GameSummary[] }>(`/me/games?limit=20${before ? `&before=${before}` : ''}`, { session: session() }))

/** 一局的完整记录：登录了先按账号取，取不到再用本机的认领码看 */
export async function fetchGame(id: string): Promise<GameRecord> {
  const s = session()
  if (s) {
    try {
      return await request<GameRecord>(`/games/${encodeURIComponent(id)}`, { session: s })
    } catch (e) {
      if (!(e instanceof RelayError) || e.status !== 404) throw e
    }
  }
  const claim = useAccount.getState().claims.find((c) => c.gameId === id)
  if (claim) return request<GameRecord>(`/games/${encodeURIComponent(id)}/peek`, { body: { seat: claim.seat, code: claim.code } })
  throw new RelayError(s ? '找不到这局，或者你没有参加' : '登录后才能看这局的复盘', 404)
}
