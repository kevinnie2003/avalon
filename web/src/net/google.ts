// Google 登录按钮：用到时才加载 Google 的脚本；用户在 Google 的弹窗里选好账号后，拿到 ID token 交给中转去验
import { GOOGLE_CLIENT_ID } from '../../../shared/src/protocol'

interface GoogleId {
  initialize(options: { client_id: string; callback: (r: { credential: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; use_fedcm_for_button?: boolean }): void
  renderButton(el: HTMLElement, options: Record<string, string | number>): void
  disableAutoSelect(): void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

let loading: Promise<GoogleId> | null = null
let onCredential: ((credential: string) => void) | null = null

function load(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const ready = () => {
      const id = window.google?.accounts.id
      if (!id) return reject(new Error('连不上 Google'))
      id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: (r) => onCredential?.(r.credential), ux_mode: 'popup', use_fedcm_for_button: true })
      resolve(id)
    }
    if (window.google?.accounts) return ready()
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = ready
    s.onerror = () => { loading = null; reject(new Error('连不上 Google')) }
    document.head.appendChild(s)
  })
  return loading
}

/** 在 el 里画 Google 的登录按钮；选好账号后调用 callback(credential) */
export async function renderGoogleButton(el: HTMLElement, callback: (credential: string) => void) {
  onCredential = callback
  const id = await load()
  id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'zh_CN', width: Math.min(320, el.clientWidth || 320) })
}

/** 退出后别自动用同一个 Google 账号登回去 */
export function forgetGoogle() {
  window.google?.accounts.id.disableAutoSelect()
}
