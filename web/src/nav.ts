// 页面地址用 # 后面的部分（GitHub Pages 上不用配置路由）：
// #/ 首页，#/r/房间号 房间，#/me 我的战绩，#/g/对局编号 复盘，#/guide 怎么玩
import { useSyncExternalStore } from 'react'

export type Route =
  | { page: 'home' }
  | { page: 'room'; code: string }
  | { page: 'me' }
  | { page: 'game'; id: string }
  | { page: 'guide' }

export function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'r' && parts[1]) return { page: 'room', code: parts[1].toUpperCase() }
  if (parts[0] === 'me') return { page: 'me' }
  if (parts[0] === 'guide') return { page: 'guide' }
  if (parts[0] === 'g' && parts[1]) return { page: 'game', id: parts[1] }
  return { page: 'home' }
}

export function href(r: Route): string {
  switch (r.page) {
    case 'room': return `#/r/${r.code}`
    case 'me': return '#/me'
    case 'guide': return '#/guide'
    case 'game': return `#/g/${encodeURIComponent(r.id)}`
    default: return '#/'
  }
}

export const go = (r: Route) => { location.hash = href(r) }

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export const useHash = () => useSyncExternalStore(subscribe, () => location.hash)

/** 房间的分享链接 */
export const roomLink = (code: string) => `${location.origin}${location.pathname}#/r/${code}`
