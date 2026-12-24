import { api } from './api'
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

/** Downscale to MAX_EDGE on the long edge and re-encode as JPEG. */
export async function prepareImage(file: File): Promise<Blob> {
  const img = await loadImage(file)
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error(translate('err.imageUnsupported'))
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', QUALITY))
  if (!blob) throw new Error(translate('err.imageProcess'))
  return blob
}

/** Shrinks the photo and saves it as the signed-in user's profile photo. */
export async function uploadAvatar(file: File): Promise<string> {
  const res = await api.avatar(await prepareImage(file))
  return res.avatar_url
}

export async function uploadImage(file: File): Promise<string> {
  const blob = await prepareImage(file)
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo'
  const res = await api.upload(blob, `${base}.jpg`)
  return res.url
}
