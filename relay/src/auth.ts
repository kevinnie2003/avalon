// 账号：用户名 + 密码。不做找回，登录后可以改密码。
// 密码用 PBKDF2-SHA256（Workers 最多允许 10 万次迭代）加每人随机盐，再用 pepper（Cloudflare secret）做一次 HMAC；
// 会话 token、认领码都是高强度随机串，库里只存 SHA-256。
// 日志里不出现用户名、密码、token、昵称
import { CODE_CHARS, PASSWORD_MIN, USERNAME_RE, type AuthResult, type UserInfo } from '../../shared/src/protocol'
import type { Env } from './env'
import { bearer, fail, json, readBody } from './http'

const PBKDF2_ITER = 100_000
const SESSION_DAYS = 180
const MAX_FAILS = 5

const enc = new TextEncoder()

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

function equal(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

async function hashPassword(password: string, salt: Uint8Array, iter: number, pepper: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256)
  const mac = await crypto.subtle.importKey('raw', enc.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', mac, bits)))
}

interface UserRow { id: string; username: string; pw_hash: string; pw_salt: string; pw_iter: number }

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
  const row = await env.DB.prepare('SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(await sha256(token), Date.now()).first<{ id: string; username: string }>()
  return row ? { id: row.id, username: row.username } : null
}

export const userFromRequest = (env: Env, request: Request) => userFromToken(env, bearer(request))

/** 连续输错的人要等一会儿：5 次之后从 30 秒起翻倍，最多 15 分钟 */
async function lockedFor(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT locked_until FROM login_failures WHERE user_id = ?').bind(userId).first<{ locked_until: number }>()
  return row ? Math.max(0, row.locked_until - Date.now()) : 0
}

async function recordFailure(env: Env, userId: string) {
  const row = await env.DB.prepare('SELECT fails FROM login_failures WHERE user_id = ?').bind(userId).first<{ fails: number }>()
  const fails = (row?.fails ?? 0) + 1
  const lock = fails >= MAX_FAILS ? Math.min(15 * 60_000, 30_000 * 2 ** (fails - MAX_FAILS)) : 0
  await env.DB.prepare('INSERT INTO login_failures (user_id, fails, locked_until) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET fails = ?2, locked_until = ?3')
    .bind(userId, fails, Date.now() + lock).run()
}

const clearFailures = (env: Env, userId: string) => env.DB.prepare('DELETE FROM login_failures WHERE user_id = ?').bind(userId).run()

const waitText = (ms: number) => `试错太多次了，请 ${Math.ceil(ms / 1000)} 秒后再试`

function checkPassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN) return `密码至少 ${PASSWORD_MIN} 位`
  if (password.length > 200) return '密码太长了'
  return null
}

async function setPassword(env: Env, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { hash: await hashPassword(password, salt, PBKDF2_ITER, env.PEPPER!), salt: b64url(salt), iter: PBKDF2_ITER }
}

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
    case 'register': {
      const username = String(body.username ?? '').trim()
      if (!USERNAME_RE.test(username)) return fail(400, '用户名要 2 到 16 个字，只能用文字、数字和下划线')
      const bad = checkPassword(body.password)
      if (bad) return fail(400, bad)
      const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()
      if (exists) return fail(409, '这个用户名已经有人用了')
      const pw = await setPassword(env, body.password as string)
      const id = crypto.randomUUID()
      try {
        await env.DB.prepare('INSERT INTO users (id, username, pw_hash, pw_salt, pw_iter, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(id, username, pw.hash, pw.salt, pw.iter, Date.now()).run()
      } catch {
        return fail(409, '这个用户名已经有人用了')
      }
      const result: AuthResult = { session: await newSession(env, id), user: { id, username } }
      return json(result)
    }

    case 'login': {
      const username = String(body.username ?? '').trim()
      const password = String(body.password ?? '')
      const row = username.length <= 32
        ? await env.DB.prepare('SELECT id, username, pw_hash, pw_salt, pw_iter FROM users WHERE username = ?').bind(username).first<UserRow>()
        : null
      if (!row) {
        // 用户名不存在时也算一遍哈希，免得从响应快慢看出用户名有没有
        await hashPassword(password, new Uint8Array(16), PBKDF2_ITER, env.PEPPER)
        return fail(401, '用户名或密码不对')
      }
      const wait = await lockedFor(env, row.id)
      if (wait > 0) return fail(429, waitText(wait))
      const hash = await hashPassword(password, fromB64url(row.pw_salt), row.pw_iter, env.PEPPER)
      if (!equal(hash, row.pw_hash)) {
        await recordFailure(env, row.id)
        return fail(401, '用户名或密码不对')
      }
      await clearFailures(env, row.id)
      const result: AuthResult = { session: await newSession(env, row.id), user: { id: row.id, username: row.username } }
      return json(result)
    }

    case 'password': {
      // 登录后改密码：要输旧密码；成功后这台以外的会话全部作废
      const token = bearer(request)
      const user = await userFromToken(env, token)
      if (!user) return fail(401, '没有登录')
      const bad = checkPassword(body.newPassword)
      if (bad) return fail(400, bad)
      const row = await env.DB.prepare('SELECT id, username, pw_hash, pw_salt, pw_iter FROM users WHERE id = ?').bind(user.id).first<UserRow>()
      if (!row) return fail(401, '没有登录')
      const wait = await lockedFor(env, row.id)
      if (wait > 0) return fail(429, waitText(wait))
      const hash = await hashPassword(String(body.password ?? ''), fromB64url(row.pw_salt), row.pw_iter, env.PEPPER)
      if (!equal(hash, row.pw_hash)) {
        await recordFailure(env, row.id)
        return fail(401, '旧密码不对')
      }
      const pw = await setPassword(env, body.newPassword as string)
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, pw_iter = ? WHERE id = ?').bind(pw.hash, pw.salt, pw.iter, row.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(row.id, await sha256(token!)),
        env.DB.prepare('DELETE FROM login_failures WHERE user_id = ?').bind(row.id),
      ])
      return json({ ok: true })
    }

    case 'username': {
      // 登录后改用户名：要输密码（用户名是登录用的，免得别人拿着你的手机改掉）。战绩跟着账号走，不受影响
      const user = await userFromRequest(env, request)
      if (!user) return fail(401, '没有登录')
      const username = String(body.username ?? '').trim()
      if (!USERNAME_RE.test(username)) return fail(400, '用户名要 2 到 16 个字，只能用文字、数字和下划线')
      const row = await env.DB.prepare('SELECT id, username, pw_hash, pw_salt, pw_iter FROM users WHERE id = ?').bind(user.id).first<UserRow>()
      if (!row) return fail(401, '没有登录')
      const wait = await lockedFor(env, row.id)
      if (wait > 0) return fail(429, waitText(wait))
      const hash = await hashPassword(String(body.password ?? ''), fromB64url(row.pw_salt), row.pw_iter, env.PEPPER)
      if (!equal(hash, row.pw_hash)) {
        await recordFailure(env, row.id)
        return fail(401, '密码不对')
      }
      await clearFailures(env, row.id)
      const taken = await env.DB.prepare('SELECT 1 FROM users WHERE username = ? AND id != ?').bind(username, row.id).first()
      if (taken) return fail(409, '这个用户名已经有人用了')
      try {
        await env.DB.prepare('UPDATE users SET username = ? WHERE id = ?').bind(username, row.id).run()
      } catch {
        return fail(409, '这个用户名已经有人用了')
      }
      return json({ user: { id: row.id, username } })
    }

    case 'logout': {
      const token = bearer(request)
      if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run()
      return json({ ok: true })
    }
  }
  return fail(404, 'not found')
}
