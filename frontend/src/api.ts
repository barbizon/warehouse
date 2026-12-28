import { clearSession, getToken } from './auth-store'
import { translateServerError } from './locales/serverErrors'
import { translate } from './i18n'
import { onRefused } from './quota'

export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
export const API_BASE = API_ORIGIN + '/api/v1'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

type Options = {
  body?: unknown
  form?: FormData
  // Do not drop the session on 401 (used where 401 may mean "wrong current password").
  keepSession?: boolean
  headers?: Record<string, string>
}

async function request<T>(method: string, path: string, opts: Options = {}): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  let body: BodyInit | undefined
  if (opts.form) {
    body = opts.form
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }

  let res: Response
  try {
    res = await fetch(API_BASE + path, { method, headers, body })
  } catch {
    throw new ApiError('', 0)
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!res.ok) {
    if (res.status === 401 && token && !opts.keepSession) clearSession()
    const msg = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : ''
    onRefused(path, msg)
    throw new ApiError(msg, res.status)
  }
  return data as T
}

// A signed-in download: a plain link cannot send the session token.
async function download(path: string): Promise<Blob> {
  const token = getToken()
  let res: Response
  try {
    res = await fetch(API_BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  } catch {
    throw new ApiError('', 0)
  }
  if (!res.ok) throw new ApiError('', res.status)
  return res.blob()
}

export const api = {
  download,
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown, o?: Options) => request<T>('POST', path, { ...o, body }),
  put: <T>(path: string, body?: unknown, o?: Options) => request<T>('PUT', path, { ...o, body }),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  del: <T = void>(path: string, body?: unknown, o?: Options) => request<T>('DELETE', path, { ...o, body }),
  upload: (file: Blob, name: string) => {
    const form = new FormData()
    form.append('file', file, name)
    return request<{ url: string }>('POST', '/images', { form })
  },
  avatar: (file: Blob) => {
    const form = new FormData()
    form.append('file', file, 'avatar.jpg')
    return request<{ avatar_url: string }>('PUT', '/me/avatar', { form })
  },
}

/** Display text for an error, in the current language (server messages are mapped, unknown ones kept). */
export function errMsg(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return translate('err.network')
    if (!e.message) return translate('err.requestFailed', { status: e.status })
    return translateServerError(e.message)
  }
  return e instanceof Error && e.message ? e.message : translate('err.generic')
}

// Relative `/api/...` image URLs are served by the API host; absolute ones pass through.
export function imageSrc(url: string | null | undefined): string {
  if (!url) return ''
  return url.startsWith('/') ? API_ORIGIN + url : url
}
