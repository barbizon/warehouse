import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { api, imageSrc } from '../api'
import { NO_CATEGORY, useCategories } from '../categories'
import { useI18n } from '../i18n'
import { uploadImages } from '../image'
import { navigate } from '../router'
import { useSession } from '../session'
import { useMorePhotos, usePhotoLimit, useStandingAllowed } from '../pages/admin/LimitsEditor'
import type { Item, WarehouseEvent } from '../types'
import { fromLocalInput, parsePrice, useAction } from '../util'
import { Field, Msg } from './Feedback'
import { MapPicker } from './MapPicker'
import { useLimitGate } from './QuotaDialog'
import { ITEMS_CHANGED } from '../seller'
import type { Place } from './MapPicker'
import { markJustPosted } from './ShareButton'

type Kind = 'sale' | 'item'

// Short steps for posting. A user without a warehouse (sellerPhotos set) posts items only; an owner: what it is, the details, the place (sales only), up to three photos.
export function PostWizard({ onClose, sellerPhotos }: { onClose: () => void; sellerPhotos?: number }) {
  const seller = sellerPhotos !== undefined
  const { user } = useSession()
  const { t } = useI18n()
  const cat = useCategories()
  const [kind, setKind] = useState<Kind>('item')
  const [step, setStepRaw] = useState(seller ? 2 : 1)
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd')
  // A sale gets one more step, its place (step 4), between the details and the photos.
  const order = kind === 'sale' ? [1, 2, 4, 3] : seller ? [2, 3] : [1, 2, 3]
  const setStep = (n: number) => { setDir(order.indexOf(n) > order.indexOf(step) ? 'fwd' : 'back'); setStepRaw(n) }
  const wid = user?.warehouse_id ?? ''
  const ownerPhotos = usePhotoLimit(wid)
  const photoLimit = sellerPhotos ?? ownerPhotos
  const MAX_PHOTOS = photoLimit ?? 0
  const morePhotos = useMorePhotos(wid, photoLimit)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('unspecified')
  const [price, setPrice] = useState('')
  const [discount, setDiscount] = useState('')
  const [date, setDate] = useState('')
  const canStanding = useStandingAllowed(wid)
  const noDates = canStanding && !date
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('14:00')
  const [photos, setPhotos] = useState<string[]>([])
  const [place, setPlace] = useState<Place>({ address: '', lat: null, lng: null })
  const [questions, setQuestions] = useState(true)
  const upload = useAction()
  const act = useAction()

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  const full = useLimitGate(wid)
  // A full limit is said here, before the owner fills anything in. The wizard always publishes.
  const choose = async (k: Kind) => {
    const blocked = await (k === 'sale' ? full('sales_per_month', 'max_active_sales') : full('items_per_month', 'max_active_items'))
    if (blocked) return onClose()
    setKind(k)
    setStep(2)
  }

  const toPhotos = () => {
    if (!title.trim()) return act.fail(kind === 'sale' ? t('openings.titleRequired') : t('inventory.nameRequired'))
    if (kind === 'item' && parsePrice(price).error) return act.fail(parsePrice(price).error)
    if (kind === 'item' && Number(discount || 0) > 90) return act.fail(t('discount.range'))
    if (kind === 'sale' && !noDates && (!date || !from)) return act.fail(t('post.dateRequired'))
    if (kind === 'sale' && !noDates && to && to <= from) return act.fail(t('openings.endBeforeStart'))
    act.reset()
    setStep(kind === 'sale' ? 4 : 3)
  }

  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_PHOTOS - photos.length)
    e.target.value = ''
    if (files.length === 0) return
    upload.run(async () => {
      const added = await uploadImages(files)
      setPhotos(p => [...p, ...added].slice(0, MAX_PHOTOS))
    })
  }

  const publish = () =>
    act.run(async () => {
      if (kind === 'item') {
        const it = await api.post<Item>(seller ? '/me/items' : `/admin/warehouses/${wid}/items`, {
          name: title.trim(), description: description.trim(), category, price: parsePrice(price).value, photo_urls: photos, questions_allowed: questions, site_discount: Number(discount || 0),
        })
        if (seller) {
          // It is public only once approved, so show it in the user's own list.
          window.dispatchEvent(new Event(ITEMS_CHANGED))
          navigate('/my-items')
        } else {
          markJustPosted(it.id)
          navigate(`/item/${it.id}`)
        }
      } else {
        const ev = await api.post<WarehouseEvent>(`/admin/warehouses/${wid}/events`, {
          title: title.trim(), description: description.trim(), photo_urls: photos, status: 'published', questions_allowed: questions,
          address: place.address.trim(), lat: place.lat, lng: place.lng,
          starts_at: noDates ? null : fromLocalInput(`${date}T${from}`), ends_at: noDates || !to ? null : fromLocalInput(`${date}T${to}`),
        })
        markJustPosted(ev.id)
        navigate(`/sale/${ev.id}`)
      }
      onClose()
    })

  return (
    <div className="wizard-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="wizard" role="dialog" aria-modal="true" aria-labelledby="wz-h">
        <div className="wizard-head">
          <div className="wizard-progress" role="progressbar" aria-valuemin={1} aria-valuemax={order.length} aria-valuenow={order.indexOf(step) + 1} aria-label={t('post.step', { n: order.indexOf(step) + 1 })}>
            {order.map((n, i) => <span key={n} className={i <= order.indexOf(step) ? 'on' : ''} />)}
          </div>
          <button type="button" className="wizard-x" aria-label={t('post.close')} onClick={onClose}>×</button>
        </div>
        <div key={step} className={`wizard-step wz-${dir}`}>

        {step === 1 && (
          <>
            <h2 id="wz-h">{t('post.title')}</h2>
            <div className="wizard-choices">
              <button type="button" className="wizard-choice wc-item" onClick={() => choose('item')}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8L3 12Z" /><circle cx="7.5" cy="8.5" r="1.5" /></svg>
                <strong>{t('post.item')}</strong><span className="muted small">{t('post.itemHint')}</span>
              </button>
              <button type="button" className="wizard-choice wc-sale" onClick={() => choose('sale')}>
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M3 10 12 4l9 6" /><path d="M5 9v11h14V9" /><path d="M9 20v-5h6v5" /></svg>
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
                <div className="two wz-two">
                  <Field label={t('common.price')}><input inputMode="decimal" dir="ltr" value={price} onChange={e => setPrice(e.target.value)} /></Field>
                  <Field label={t('discount.short')}><input inputMode="numeric" dir="ltr" maxLength={2} placeholder="0" value={discount} onChange={e => setDiscount(e.target.value.replace(/\D/g, ''))} /></Field>
                  <Field label={t('common.category')}>
                    <select value={category} onChange={e => setCategory(e.target.value)}>
                      <option value={NO_CATEGORY}>{t('cat.unspecified')}</option>
                      {cat.list.map(c => <option key={c.slug} value={c.slug}>{cat.label(c)}</option>)}
                    </select>
                  </Field>
                </div>
              ) : (
                <>
                  <div className="wz-when">
                    <Field label={t('post.date')}><input type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
                    <Field label={t('post.from')}><input type="time" value={from} onChange={e => setFrom(e.target.value)} /></Field>
                    <Field label={t('post.to')}><input type="time" value={to} onChange={e => setTo(e.target.value)} /></Field>
                  </div>
                  {canStanding && <p className="muted small field-note">{t('sale.datesOptional')}</p>}
                </>
              )}
              <label className="check small"><input type="checkbox" checked={questions} onChange={e => setQuestions(e.target.checked)} /> {t('questions.allow')}</label>
            </div>
            <Msg error={act.error} />
            <div className="wizard-foot">
              <button type="button" className="btn btn-ghost" onClick={() => { if (seller) return onClose(); act.reset(); setStep(1) }}>{t('post.back')}</button>
              <button type="button" className="btn" onClick={toPhotos}>{t('post.next')}</button>
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <h2 id="wz-h">{t('place.title')}</h2>
            <div className="wizard-scroll"><MapPicker value={place} onChange={setPlace} label={false} /></div>
            <div className="wizard-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>{t('post.back')}</button>
              <button type="button" className="btn" onClick={() => setStep(3)}>{t('post.next')}</button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2 id="wz-h">{t('post.photos')} {MAX_PHOTOS > 0 && <span className="muted small"><bdi dir="ltr">{photos.length} / {MAX_PHOTOS}</bdi></span>}</h2>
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
                <label className="wizard-choice wc-sale file-btn" aria-disabled={upload.busy}>
                  <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={add} disabled={upload.busy} />
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4Z" /><circle cx="12" cy="13" r="3.5" /></svg>
                  <strong>{t('post.camera')}</strong>
                </label>
                <label className="wizard-choice wc-item file-btn" aria-disabled={upload.busy}>
                  <input type="file" accept="image/*" multiple className="sr-only" onChange={add} disabled={upload.busy} />
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></svg>
                  <strong>{t('post.gallery')}</strong>
                </label>
              </div>
            )}
            {MAX_PHOTOS > 0 && photos.length >= MAX_PHOTOS && morePhotos && <button type="button" className="link-btn quota-link" onClick={morePhotos}>{t('quota.morePhotos')}</button>}
            {upload.busy && <p className="muted small">{t('image.uploading')}</p>}
            <Msg error={upload.error || act.error} />
            <div className="wizard-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(kind === 'sale' ? 4 : 2)}>{t('post.back')}</button>
              <button type="button" className="btn" disabled={act.busy || upload.busy || (!wid && !seller)} onClick={publish}>{act.busy ? t('post.publishing') : t('post.publish')}</button>
            </div>
          </>
        )}
        </div>
      </div>
    </div>
  )
}
