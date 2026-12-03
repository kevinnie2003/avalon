// 账号：只用 Google 登录。网页从 Google 拿到 ID token（JWT），这里验签名、签发方、受众和过期时间，
// 然后用 HMAC(PEPPER, Google 账号的 sub) 当作这个人的键。库里不存 sub 原文、邮箱、头像和 Google 上的名字；
// 昵称是自己起的，随时能改。会话 token、认领码都是高强度随机串，库里只存 SHA-256。
// 日志里不出现昵称、token
import { CODE_CHARS, GOOGLE_CLIENT_ID, cleanName, type AuthResult, type UserInfo } from '../../shared/src/protocol'
import type { Env } from './env'
import { bearer, fail, json, readBody } from './http'

const SESSION_DAYS = 180
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs'
const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com']

const enc = new TextEncoder()
const dec = new TextDecoder()

export function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)))

/** 好认好抄的随机码，比如 7KQM-3XHP-…（认领码用） */
export function randomCode(groups = 4): string {
  const bytes = crypto.getRandomValues(new Uint8Array(groups * 4))
  const chars = Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length])
  return Array.from({ length: groups }, (_, i) => chars.slice(i * 4, i * 4 + 4).join('')).join('-')
}

/** 用户输入的码：去掉空格、横线，统一大写 */
export const normalizeTypedCode = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s))
  return b64url(new Uint8Array(buf))
}

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg))))
}

// ——— Google 的 ID token ———

interface Jwk { kid: string; kty: string; n: string; e: string }
let certs: { keys: Jwk[]; until: number } | null = null

/** Google 的公钥，按它给的 max-age 缓存；测试时用 GOOGLE_JWKS 里的假公钥 */
async function googleKeys(env: Env, fresh = false): Promise<Jwk[]> {
  if (env.GOOGLE_JWKS) return (JSON.parse(env.GOOGLE_JWKS) as { keys: Jwk[] }).keys
  if (!fresh && certs && certs.until > Date.now()) return certs.keys
  const res = await fetch(GOOGLE_CERTS)
  if (!res.ok) throw new Error('拿不到 Google 公钥')
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600)
  const { keys } = (await res.json()) as { keys: Jwk[] }
  certs = { keys, until: Date.now() + Math.min(maxAge, 86_400) * 1000 }
  return keys
}

function parsePart(s: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(dec.decode(fromB64url(s)))
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 验 Google 的 ID token：签名、签发方、受众（我们的客户端 ID）、过期时间都对才返回 sub，否则 null */
export async function verifyGoogleToken(env: Env, token: unknown): Promise<string | null> {
  if (typeof token !== 'string' || token.length > 8192) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const header = parsePart(parts[0])
  const payload = parsePart(parts[1])
  if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') return null

  let jwk = (await googleKeys(env)).find((k) => k.kid === header.kid)
  // Google 换了密钥时缓存里还没有，重新拿一次
  if (!jwk && !env.GOOGLE_JWKS) jwk = (await googleKeys(env, true)).find((k) => k.kid === header.kid)
  if (!jwk || jwk.kty !== 'RSA') return null

  let ok = false
  try {
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`))
  } catch {
    return null
  }
  if (!ok) return null

  const now = Date.now() / 1000
  if (!GOOGLE_ISSUERS.includes(payload.iss as string)) return null
  if (payload.aud !== GOOGLE_CLIENT_ID) return null
  if (typeof payload.exp !== 'number' || payload.exp < now - 60) return null
  if (typeof payload.iat === 'number' && payload.iat > now + 300) return null
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) return null
  return payload.sub
}

// ——— 会话 ———

async function newSession(env: Env, userId: string): Promise<string> {
  const token = randomToken()
  const now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .bind(await sha256(token), userId, now, now + SESSION_DAYS * 86_400_000).run()
  return token
}

/** 从会话 token 找到用户（过期或不存在是 null） */
export async function userFromToken(env: Env, token: string | undefined | null): Promise<UserInfo | null> {
  if (!token || token.length > 200) return null
  const row = await env.DB.prepare('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(token), Date.now()).first<{ id: string; name: string }>()
  return row ? { id: row.id, name: row.name } : null
}

export const userFromRequest = (env: Env, request: Request) => userFromToken(env, bearer(request))

const defaultName = () => `玩家${1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)}`

/** /auth/... 的请求；不是账号接口返回 null */
export async function handleAuth(request: Request, env: Env, path: string[]): Promise<Response | null> {
  if (path[0] !== 'auth') return null
  if (request.method === 'GET' && path[1] === 'me') {
    const user = await userFromRequest(env, request)
    return user ? json({ user }) : fail(401, '没有登录')
  }
  if (request.method !== 'POST') return fail(405, '不支持')
  if (!env.PEPPER) return fail(503, '服务器还没有设置好账号功能')
  const body = await readBody(request)

  switch (path[1]) {
    case 'google': {
      // 用 Google 登录；第一次登录自动建账号，昵称先用网页带来的（房间里的名字），没有就随机一个
      const sub = await verifyGoogleToken(env, body.credential)
      if (!sub) return fail(401, 'Google 登录没有成功，请再试一次')
      const key = await hmac(env.PEPPER, `google:${sub}`)
      const find = () => env.DB.prepare('SELECT id, name FROM users WHERE google_key = ?').bind(key).first<UserInfo>()
      let user = await find()
      if (!user) {
        const id = crypto.randomUUID()
        const name = cleanName(body.name) || defaultName()
        // 同一个人在两台手机上同时第一次登录，只会建一个账号
        await env.DB.prepare('INSERT INTO users (id, google_key, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(google_key) DO NOTHING')
          .bind(id, key, name, Date.now()).run()
        user = await find()
        if (!user) return fail(500, '出错了，请再试一次')
      }
      const result: AuthResult = { session: await newSession(env, user.id), user: { id: user.id, name: user.name } }
      return json(result)
    }

    case 'name': {
      const user = await userFromRequest(env, request)
      if (!user) return fail(401, '没有登录')
      const name = cleanName(body.name)
      if (!name) return fail(400, '昵称不能是空的')
      await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, user.id).run()
      return json({ user: { id: user.id, name } })
    }

    case 'delete': {
      // 删除账号：会话全部作废，打过的局留着，但不再和任何账号关联
      const user = await userFromRequest(env, request)
      if (!user) return fail(401, '没有登录')
      await env.DB.batch([
        env.DB.prepare('UPDATE game_players SET user_id = NULL WHERE user_id = ?').bind(user.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
      ])
      return json({ ok: true })
    }

    case 'logout': {
      const token = bearer(request)
      if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
      return json({ ok: true })
    }
  }
  return fail(404, 'not found')
}
