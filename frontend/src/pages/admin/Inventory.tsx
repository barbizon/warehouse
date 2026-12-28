import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PhotoListField } from '../../components/ImageFields'
import { useMorePhotos, usePhotoLimit } from './LimitsEditor'
import { useLimitGate } from '../../components/QuotaDialog'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import { useI18n } from '../../i18n'
import { useSession } from '../../session'
import { PromoteButton } from '../../components/Promote'
import { NO_CATEGORY, useCategories } from '../../categories'
import type { Item } from '../../types'
import { fmtPrice, parsePrice, useAction, useAsync } from '../../util'

const FILTER_LABEL = { all: 'common.all', available: 'item.available', sold: 'item.sold' } as const

/** base and photos: a user without a warehouse posts to their own items, with their own photo limit. */
export function ItemForm({ wid, item, onDone, onCancel, base = `/admin/warehouses/${wid}/items`, photos: photoMax }: { wid: string; item: Item | null; onDone: () => void; onCancel: () => void; base?: string; photos?: number }) {
  const { t } = useI18n()
  const cat = useCategories()
  const [name, setName] = useState(item?.name ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [category, setCategory] = useState<string>(item?.category ?? 'unspecified')
  const [price, setPrice] = useState(item?.price != null ? String(item.price) : '')
  const [currency, setCurrency] = useState(item?.currency ?? '')
  const [discount, setDiscount] = useState(item?.site_discount ? String(item.site_discount) : '')
  const ownPhotos = usePhotoLimit(wid)
  const maxPhotos = photoMax ?? ownPhotos
  const morePhotos = useMorePhotos(wid, maxPhotos)
  const [photos, setPhotos] = useState<string[]>(item?.photo_urls ?? [])
  const [questions, setQuestions] = useState(item?.questions_allowed ?? true)
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('inventory.nameRequired'))
    const p = parsePrice(price)
    if (p.error) return act.fail(p.error)
    const disc = Number(discount || 0)
    if (disc > 90) return act.fail(t('discount.range'))
    return act.run(async () => {
      const body: Record<string, unknown> = { name: name.trim(), description: description.trim(), category, price: p.value, photo_urls: photos, questions_allowed: questions, site_discount: disc }
      if (currency.trim()) body.currency = currency.trim().toUpperCase()
      if (item) await api.put<Item>(`${base}/${item.id}`, body)
      else await api.post<Item>(base, body)
      onDone()
    })
  }

  return (
    <form className="form panel cols lead" onSubmit={submit} noValidate>
      <h3>{item ? t('inventory.edit') : t('inventory.new')}</h3>
      <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label={t('common.category')}>
        <select value={category} onChange={e => setCategory(e.target.value)}>
          <option value={NO_CATEGORY}>{t('cat.unspecified')}</option>
                      {cat.list.map(c => <option key={c.slug} value={c.slug}>{cat.label(c)}</option>)}
        </select>
      </Field>
      <Field label={t('discount.label')} hint={t('discount.hint')}><input dir="ltr" inputMode="numeric" maxLength={2} placeholder="0" value={discount} onChange={e => setDiscount(e.target.value.replace(/\D/g, ''))} /></Field>
      <div className="two">
        <Field label={t('common.price')} hint={t('inventory.priceHint')}><input dir="ltr" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field label={t('common.currency')} hint={t('inventory.currencyHint')}><input dir="ltr" maxLength={3} value={currency} onChange={e => setCurrency(e.target.value)} /></Field>
      </div>
      <Field label={t('common.description')}><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <PhotoListField label={t('photos.label')} value={photos} onChange={setPhotos} max={maxPhotos} onMore={morePhotos} />
      <label className="check small"><input type="checkbox" checked={questions} onChange={e => setQuestions(e.target.checked)} /> {t('questions.allow')}</label>
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('inventory.save')}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function Inventory({ wid }: { wid: string }) {
  const { t } = useI18n()
  const cat = useCategories()
  const superadmin = useSession().user?.role === 'superadmin'
  const [filter, setFilter] = useState<'all' | 'available' | 'sold'>('all')
  const { data, error, loading, reload, mutate } = useAsync(() => api.get<Item[]>(`/admin/warehouses/${wid}/items?status=all`), [wid])
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const full = useLimitGate(wid)
  const add = async () => { if (!(await full('items_per_month', 'max_active_items'))) setEditing('new') }
  const [confirmId, setConfirmId] = useState('')
  const act = useAction()

  const toggle = (it: Item) =>
    act.run(async () => {
      const upd = await api.patch<Item>(`/admin/warehouses/${wid}/items/${it.id}/status`, { status: it.status === 'sold' ? 'available' : 'sold' })
      mutate(list => list.map(x => (x.id === upd.id ? upd : x)))
    })
  const remove = (id: string) =>
    act.run(async () => {
      await api.del(`/admin/warehouses/${wid}/items/${id}`)
      setConfirmId('')
      mutate(list => list.filter(x => x.id !== id))
    })

  if (editing) {
    return (
      <ItemForm
        wid={wid}
        item={editing === 'new' ? null : editing}
        onCancel={() => setEditing(null)}
        onDone={() => {
          setEditing(null)
          reload()
        }}
      />
    )
  }

  const shown = (data ?? []).filter(i => filter === 'all' || i.status === filter)

  return (
    <>
      <div className="section-head tab-head tab-head-split">
        <div className="seg" role="group" aria-label={t('inventory.filter')}>
          {(['all', 'available', 'sold'] as const).map(f => (
            <button key={f} type="button" className={filter === f ? 'is-active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(FILTER_LABEL[f])}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-sm" onClick={add}>{t('inventory.add')}</button>
      </div>
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>{t('inventory.none')}</Empty>}
      <ul className="inv-list">
        {shown.map(it => (
          <li key={it.id} className="inv-row">
            <a href={`#/item/${it.id}`} className="inv-thumb" aria-label={it.name}>
              {it.photo_urls[0] ? <img src={imageSrc(it.photo_urls[0])} alt="" loading="lazy" /> : <span className="thumb-empty" aria-hidden="true" />}
            </a>
            <div className="inv-main">
              <strong>{it.name}</strong>
              <span className="muted small">{it.category !== 'unspecified' && <>{cat.name(it.category)} · </>}<bdi>{fmtPrice(it.price, it.currency)}</bdi>{it.fav_count > 0 && <> · <span className="fav-meta" aria-label={t('fav.count', { count: it.fav_count })}>♥ {it.fav_count}</span></>}{it.site_discount > 0 && <> · <span className="disc-meta"><bdi dir="ltr">{it.site_discount}%</bdi> {t('discount.usedBy', { count: it.discount_uses })}</span></>}</span>
            </div>
            {confirmId === it.id ? (
              <div className="inv-confirm">
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(it.id)} disabled={act.busy}>{act.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={act.busy}>{t('common.keep')}</button>
              </div>
            ) : (
              <div className="inv-actions">
                <button type="button" className={`inv-status ${it.status === 'sold' ? 'is-sold' : 'is-ok'}`} onClick={() => toggle(it)} disabled={act.busy}
                  title={it.status === 'sold' ? t('inventory.markAvailable') : t('inventory.markSold')}>
                  {it.status === 'sold' ? t('item.sold') : t('item.available')}
                </button>
                {superadmin && <PromoteButton kind="item" id={it.id} name={it.name} />}
                <button type="button" className="icon-btn" onClick={() => setEditing(it)} aria-label={`${t('common.edit')}: ${it.name}`} title={t('common.edit')}><PencilIcon /></button>
                <button type="button" className="icon-btn" onClick={() => setConfirmId(it.id)} aria-label={`${t('common.delete')}: ${it.name}`} title={t('common.delete')}><TrashIcon /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
