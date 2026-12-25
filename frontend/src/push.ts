import { api } from './api'
import { getLang, translate } from './i18n'
import type { Lang } from './i18n'

export type PushState = 'unsupported' | 'unconfigured' | 'blocked' | 'disabled' | 'enabled'

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY || ''

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

function keyBytes(b64url: string) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const raw = atob((b64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export async function getPushState(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  if (!VAPID) return 'unconfigured'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'disabled'
  // Already allowed: make sure this device is subscribed and tied to whoever is signed in now, without asking again.
  try {
    await enablePush()
    return 'enabled'
  } catch {
    return 'disabled'
  }
}

export async function enablePush(): Promise<void> {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error(translate('err.notificationsDenied'))
  const reg = await navigator.serviceWorker.ready
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }))
  await api.post('/push/subscriptions', { ...sub.toJSON(), lang: getLang() })
}

/** Tell the server which language this device's notifications should use. Silent: errors are ignored. */
export async function syncPushLang(lang: Lang): Promise<void> {
  try {
    if (!supported() || !VAPID || Notification.permission !== 'granted') return
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (!sub) return
    await api.post('/push/subscriptions', { ...sub.toJSON(), lang })
  } catch {
    // best effort
  }
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await api.del('/push/subscriptions', { endpoint: sub.endpoint })
  await sub.unsubscribe()
}
