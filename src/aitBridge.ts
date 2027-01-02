import { aitOrigins } from './aitConfig.ts'

export const isAit = import.meta.env?.MODE === 'ait' && typeof window !== 'undefined' &&
  (aitOrigins.includes(window.location.origin) || '__appsInTossConstants' in window)

const sdk = isAit ? import('@apps-in-toss/web-framework') : null
const backend = 'https://antmarket-exchange.marulab.workers.dev'
export const apiBase = isAit ? new URL(import.meta.env.VITE_AIT_API_ORIGIN || backend).origin : ''
export const wsBase = isAit ? new URL(import.meta.env.VITE_AIT_WS_ORIGIN || apiBase.replace(/^https:/, 'wss:')).origin : ''
if (isAit && (!apiBase.startsWith('https://') || !wsBase.startsWith('wss://'))) {
  throw new Error('Secure API and WebSocket origins required')
}

// SameSite web cookies cannot identify a cross-site WebView.
const sessionKey = 'antmarket.ait.session'
let token: string | null = null
export async function restoreSession() {
  if (sdk) token = await (await sdk).Storage.getItem(sessionKey)
}

export async function rememberSession(value: string) {
  if (!sdk) return
  await (await sdk).Storage.setItem(sessionKey, value)
  token = value
}

export async function clearSession() {
  token = null
  if (!sdk) return
  try {
    await (await sdk).Storage.removeItem(sessionKey)
  } catch {}
}

export function authHeaders(): Record<string, string> {
  return token ? { authorization: 'Bearer ' + token } : {}
}

export function marketSocket(url: string) {
  return token && url === wsBase + '/api/ws'
    ? new WebSocket(url, ['antmarket', 'session.' + token])
    : new WebSocket(url)
}

export function subscribeBack(handle: () => boolean) {
  if (!sdk) return
  let disposed = false
  let unsubscribe: (() => void) | undefined
  void sdk.then(({ graniteEvent, closeView }) => {
    if (disposed) return
    unsubscribe = graniteEvent.addEventListener('backEvent', {
      onEvent: () => {
        if (!handle()) void closeView()
      },
      onError: () => {}
    })
  }).catch(() => {})
  return () => {
    disposed = true
    unsubscribe?.()
  }
}
