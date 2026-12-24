import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { api, imageSrc } from '../api'
import { CATEGORIES, categoryKey } from '../categories'
import { useI18n } from '../i18n'
import { uploadImage } from '../image'
import { navigate } from '../router'
import { useSession } from '../session'
import type { Item, Warehouse, WarehouseEvent } from '../types'
import { fromLocalInput, parsePrice, useAction } from '../util'
import { Field, Msg } from './Feedback'

type Kind = 'sale' | 'item'
const MAX_PHOTOS = 3

// Three short steps for an owner: what it is, the details, up to three photos.
export function PostWizard({ onClose }: { onClose: () => void }) {
  const { user } = useSession()
  const { t } = useI18n()
  const [step, setStep] = useState(1)
  const [kind, setKind] = useState<Kind>('item')
  const [warehouses, setWarehouses] = useState<Warehouse[]>([])
  const [wid, setWid] = useState(user?.warehouse_id ?? '')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('unspecified')
  const [price, setPrice] = useState('')
  const [date, setDate] = useState('')
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('14:00')
  const [photos, setPhotos] = useState<string[]>([])
  const upload = useAction()
  const act = useAction()

  // The main admin has no warehouse of their own: let them pick one.
  useEffect(() => {
    if (user?.role !== 'superadmin') return
    void api.get<Warehouse[]>('/platform/warehouses').then(list => {
      setWarehouses(list)
      setWid(w => w || list[0]?.id || '')
    })
  }, [user?.role])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  const choose = (k: Kind) => { setKind(k); setStep(2) }

  const toPhotos = () => {
    if (!title.trim()) return act.fail(kind === 'sale' ? t('openings.titleRequired') : t('inventory.nameRequired'))
    if (kind === 'item' && parsePrice(price).error) return act.fail(parsePrice(price).error)
    if (kind === 'sale' && (!date || !from)) return act.fail(t('post.dateRequired'))
    if (kind === 'sale' && to && to <= from) return act.fail(t('openings.endBeforeStart'))
    act.reset()
    setStep(3)
  }

  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - photos.length)
    e.target.value = ''
    if (files.length === 0) return
    upload.run(async () => {
      const added: string[] = []
      for (const f of files) added.push(await uploadImage(f))
      setPhotos(p => [...p, ...added].slice(0, MAX_PHOTOS))
    })
  }

  const publish = () =>
    act.run(async () => {
      if (kind === 'item') {
        const it = await api.post<Item>(`/admin/warehouses/${wid}/items`, {
          name: title.trim(), description: description.trim(), category, price: parsePrice(price).value, photo_urls: photos,
        })
        navigate(`/item/${it.id}`)
      } else {
        const ev = await api.post<WarehouseEvent>(`/admin/warehouses/${wid}/events`, {
          title: title.trim(), description: description.trim(), photo_urls: photos, status: 'published',
          starts_at: fromLocalInput(`${date}T${from}`), ends_at: to ? fromLocalInput(`${date}T${to}`) : null,
        })
        navigate(`/sale/${ev.id}`)
      }
      onClose()
    })

  return (
    <div className="wizard-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="wizard" role="dialog" aria-modal="true" aria-labelledby="wz-h">
        <div className="wizard-head">
          <span className="muted small">{t('post.step', { n: step })}</span>
          <button type="button" className="wizard-x" aria-label={t('post.close')} onClick={onClose}>×</button>
        </div>

        {step === 1 && (
          <>
            <h2 id="wz-h">{t('post.title')}</h2>
            {warehouses.length > 1 && (
              <Field label={t('common.warehouse')}>
                <select value={wid} onChange={e => setWid(e.target.value)}>
                  {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </Field>
            )}
            <div className="wizard-choices">
              <button type="button" className="wizard-choice" onClick={() => choose('item')}>
                <strong>{t('post.item')}</strong><span className="muted small">{t('post.itemHint')}</span>
              </button>
              <button type="button" className="wizard-choice" onClick={() => choose('sale')}>
                <strong>{t('post.sale')}</strong><span className="muted small">{t('post.saleHint')}</span>
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2 id="wz-h">{kind === 'sale' ? t('post.sale') : t('post.item')}</h2>
            <div className="form">
              <Field label={kind === 'sale' ? t('common.title') : t('common.name')}><input value={title} onChange={e => setTitle(e.target.value)} autoFocus /></Field>
              <Field label={t('common.description')}><textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} /></Field>
              {kind === 'item' ? (
                <div className="two">
                  <Field label={t('common.price')}><input inputMode="decimal" dir="ltr" value={price} onChange={e => setPrice(e.target.value)} /></Field>
                  <Field label={t('common.category')}>
                    <select value={category} onChange={e => setCategory(e.target.value)}>
                      {CATEGORIES.map(c => <option key={c} value={c}>{t(categoryKey(c))}</option>)}
                    </select>
                  </Field>
                </div>
              ) : (
                <>
                  <Field label={t('post.date')}><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
                  <div className="two">
                    <Field label={t('post.from')}><input type="time" value={from} onChange={e => setFrom(e.target.value)} /></Field>
                    <Field label={t('post.to')}><input type="time" value={to} onChange={e => setTo(e.target.value)} /></Field>
                  </div>
                </>
              )}
            </div>
            <Msg error={act.error} />
            <div className="wizard-foot">
              <button type="button" className="btn btn-ghost" onClick={() => { act.reset(); setStep(1) }}>{t('post.back')}</button>
              <button type="button" className="btn" onClick={toPhotos}>{t('post.next')}</button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2 id="wz-h">{t('post.photos')}</h2>
            {photos.length > 0 && (
              <ul className="wizard-photos">
                {photos.map((u, i) => (
                  <li key={u}>
                    <img src={imageSrc(u)} alt="" />
                    <button type="button" aria-label={t('photos.remove', { n: i + 1 })} onClick={() => setPhotos(photos.filter((_, k) => k !== i))}>×</button>
                  </li>
                ))}
              </ul>
            )}
            {photos.length < MAX_PHOTOS && (
              <div className="wizard-choices">
                <label className="wizard-choice file-btn" aria-disabled={upload.busy}>
                  <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={add} disabled={upload.busy} />
                  <strong>{t('post.camera')}</strong>
                </label>
                <label className="wizard-choice file-btn" aria-disabled={upload.busy}>
                  <input type="file" accept="image/*" multiple className="sr-only" onChange={add} disabled={upload.busy} />
                  <strong>{t('post.gallery')}</strong>
                </label>
              </div>
            )}
            {upload.busy && <p className="muted small">{t('image.uploading')}</p>}
            <Msg error={upload.error || act.error} />
            <div className="wizard-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>{t('post.back')}</button>
              <button type="button" className="btn" disabled={act.busy || upload.busy || !wid} onClick={publish}>{act.busy ? t('post.publishing') : t('post.publish')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
