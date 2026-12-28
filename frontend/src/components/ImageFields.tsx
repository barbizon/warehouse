import { useId } from 'react'
import type { ChangeEvent } from 'react'
import { imageSrc } from '../api'
import { useI18n } from '../i18n'
import { uploadImage, uploadImages } from '../image'
import { useAction } from '../util'
import { Msg } from './Feedback'

/** Single optional image: upload (downscaled), replace, remove. */
export function ImageField({ label, value, onChange }: { label: string; value: string; onChange: (url: string) => void }) {
  const id = useId()
  const { t } = useI18n()
  const act = useAction()

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    act.run(async () => {
      onChange(await uploadImage(file))
    })
  }

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {value && <img className="upload-preview" src={imageSrc(value)} alt="" />}
      <div className="row">
        <label className="btn btn-sm btn-ghost file-btn" aria-disabled={act.busy}>
          <input id={id} type="file" accept="image/*" className="sr-only" onChange={pick} disabled={act.busy} />
          {act.busy ? t('image.uploading') : value ? t('image.replace') : t('image.upload')}
        </label>
        {value && !act.busy && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange('')}>{t('common.remove')}</button>
        )}
      </div>
      <Msg error={act.error} />
    </div>
  )
}

/** Ordered list of photos: add several, reorder, remove. First photo is the cover. */
export function PhotoListField({ label, value, onChange, max, onMore }: { label: string; value: string[]; onChange: (urls: string[]) => void; max: number | null; onMore?: () => void }) {
  const { t } = useI18n()
  const act = useAction()

  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, Math.max(0, (max ?? 0) - value.length))
    e.target.value = ''
    if (files.length === 0) return
    act.run(async () => {
      onChange([...value, ...(await uploadImages(files))])
    })
  }
  const move = (i: number, d: number) => {
    const next = value.slice()
    const j = i + d
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  const remove = (i: number) => onChange(value.filter((_, k) => k !== i))

  return (
    <div className="field">
      <span className="field-label">{label} {max != null && <span className={max < value.length ? 'photo-count is-over' : 'muted small'}><bdi dir="ltr">{value.length} / {max}</bdi></span>}</span>
      {max != null && max < value.length && <p className="msg msg-error small">{t('photos.overLimit', { n: max })}</p>}
      {value.length > 0 && (
        <ul className="photo-list">
          {value.map((u, i) => (
            <li key={u}>
              <img src={imageSrc(u)} alt={t('photos.alt', { n: i + 1 })} />
              <div className="photo-actions">
                {i === 0 && <span className="small muted">{t('photos.cover')}</span>}
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('photos.earlier', { n: i + 1 })}><span className="flip" aria-hidden="true">←</span></button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label={t('photos.later', { n: i + 1 })}><span className="flip" aria-hidden="true">→</span></button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => remove(i)} aria-label={t('photos.remove', { n: i + 1 })}>{t('common.remove')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {max != null && value.length < max && <div className="row">
        <label className="btn btn-sm btn-ghost file-btn" aria-disabled={act.busy}>
          <input type="file" accept="image/*" multiple className="sr-only" onChange={add} disabled={act.busy} />
          {act.busy ? t('image.uploading') : t('photos.add')}
        </label>
      </div>}
      {max != null && value.length >= max && onMore && <button type="button" className="link-btn quota-link" onClick={onMore}>{t('quota.morePhotos')}</button>}
      <Msg error={act.error} />
    </div>
  )
}
