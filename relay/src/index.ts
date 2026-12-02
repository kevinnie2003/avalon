// 阿瓦隆中转的入口：开房间、连房间（WebSocket）、账号、战绩。
// 消息格式见 shared/src/protocol.ts
import { CODE_CHARS, CODE_LENGTH, normalizeCode } from '../../shared/src/protocol'
import { handleAuth } from './auth'
import type { Env } from './env'
import { handleGames } from './games'
import { cors, fail, json, readBody } from './http'

export { Room } from './room'
export type { Env } from './env'

function randomRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
    const path = url.pathname.split('/').filter(Boolean)

    try {
      // 开房间：随机一个没人用的房间号
      if (request.method === 'POST' && path.length === 1 && path[0] === 'rooms') {
        const body = await readBody(request)
        for (let i = 0; i < 30; i++) {
          const code = randomRoomCode()
          const stub = env.ROOM.get(env.ROOM.idFromName(code))
          const hostToken = await stub.init(code, Number(body.players) || 5)
          if (hostToken) return json({ code, hostToken })
        }
        return fail(503, '房间号用完了，请稍后再试')
      }

      // /rooms/<房间号> 看房间在不在；/rooms/<房间号>/ws 连上房间
      if (path[0] === 'rooms' && path.length >= 2) {
        const code = normalizeCode(path[1])
        if (code.length !== CODE_LENGTH) return fail(404, '房间号不对')
        const stub = env.ROOM.get(env.ROOM.idFromName(code))
        if (path[2] === 'ws') {
          if (request.headers.get('Upgrade') !== 'websocket') return new Response('需要 WebSocket', { status: 426 })
          return stub.fetch(request)
        }
        const info = await stub.info()
        return info ? json(info) : fail(404, '没有这个房间')
      }

      const auth = await handleAuth(request, env, path)
      if (auth) return auth
      const games = await handleGames(request, env, path, url)
      if (games) return games

      if (url.pathname === '/') return new Response('avalon relay ok', { headers: cors })
      return fail(404, 'not found')
    } catch (e) {
      // 只记错误类型，不记请求内容
      console.error('request failed', e instanceof Error ? e.name : 'unknown')
      return fail(500, '服务器出错了')
    }
  },
} satisfies ExportedHandler<Env>
