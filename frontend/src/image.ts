import { api, API_BASE, ApiError } from './api'
import { clearSession, getToken } from './auth-store'
import { uploadProgress } from './uploadProgress'
import { translate } from './i18n'

const MAX_EDGE = 1600
const QUALITY = 0.82

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(translate('err.imageRead')))
    }
    img.src = url
  })
}

/** Downscale to MAX_EDGE on the long edge and re-encode as JPEG. With square, crop the centre square first (profile photos). */
export async function prepareImage(file: File, square?: number): Promise<Blob> {
  const img = await loadImage(file)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  const sw = square ? side : img.naturalWidth
  const sh = square ? side : img.naturalHeight
  const sx = (img.naturalWidth - sw) / 2
  const sy = (img.naturalHeight - sh) / 2
  const scale = Math.min(1, (square ?? MAX_EDGE) / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(translate('err.imageUnsupported'))
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h)
  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', QUALITY))
  if (!blob) throw new Error(translate('err.imageProcess'))
  return blob
}

/** Shrinks the photo and saves it as the signed-in user's profile photo. */
export async function uploadAvatar(file: File): Promise<string> {
  const res = await api.avatar(await prepareImage(file, 400))
  return res.avatar_url
}

/** Sends one prepared photo, reporting how much has gone up. */
function sendWithProgress(blob: Blob, name: string, onProgress: (frac: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.append('file', blob, name)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', API_BASE + '/admin/images')
    const token = getToken()
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onerror = () => reject(new ApiError('', 0))
    xhr.onload = () => {
      let data: { url?: string; error?: string } = {}
      try { data = JSON.parse(xhr.responseText) } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.url) return resolve(data.url)
      if (xhr.status === 401 && token) clearSession()
      reject(new ApiError(data.error ?? '', xhr.status))
    }
    xhr.send(form)
  })
}

/** Uploads photos one after another with the progress ring on screen, ending in a green check. */
export async function uploadImages(files: File[]): Promise<string[]> {
  uploadProgress.start(files.length)
  const urls: string[] = []
  try {
    for (let i = 0; i < files.length; i++) {
      const blob = await prepareImage(files[i])
      const base = files[i].name.replace(/\.[^.]+$/, '') || 'photo'
      urls.push(await sendWithProgress(blob, `${base}.jpg`, f => uploadProgress.step(i, f)))
      uploadProgress.step(i + 1, 0)
    }
  } catch (e) {
    uploadProgress.finish(false)
    throw e
  }
  uploadProgress.finish(true)
  return urls
}

export async function uploadImage(file: File): Promise<string> {
  return (await uploadImages([file]))[0]
}
