import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PhotoListField } from '../../components/ImageFields'
import { useI18n } from '../../i18n'
import { CATEGORIES, categoryKey } from '../../categories'
import type { Item } from '../../types'
import { fmtPrice, parsePrice, useAction, useAsync } from '../../util'

const FILTER_LABEL = { all: 'common.all', available: 'item.available', sold: 'item.sold' } as const

function ItemForm({ wid, item, onDone, onCancel }: { wid: string; item: Item | null; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(item?.name ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [category, setCategory] = useState<string>(item?.category ?? 'unspecified')
  const [price, setPrice] = useState(item?.price != null ? String(item.price) : '')
  const [currency, setCurrency] = useState(item?.currency ?? '')
  const [photos, setPhotos] = useState<string[]>(item?.photo_urls ?? [])
  const [questions, setQuestions] = useState(item?.questions_allowed ?? true)
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('inventory.nameRequired'))
    const p = parsePrice(price)
    if (p.error) return act.fail(p.error)
    return act.run(async () => {
      const body: Record<string, unknown> = { name: name.trim(), description: description.trim(), category, price: p.value, photo_urls: photos, questions_allowed: questions }
      if (currency.trim()) body.currency = currency.trim().toUpperCase()
      if (item) await api.put<Item>(`/admin/warehouses/${wid}/items/${item.id}`, body)
      else await api.post<Item>(`/admin/warehouses/${wid}/items`, body)
      onDone()
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <h3>{item ? t('inventory.edit') : t('inventory.new')}</h3>
      <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label={t('common.category')}>
        <select value={category} onChange={e => setCategory(e.target.value)}>
          {CATEGORIES.map(c => <option key={c} value={c}>{t(categoryKey(c))}</option>)}
        </select>
      </Field>
      <div className="two">
        <Field label={t('common.price')} hint={t('inventory.priceHint')}><input dir="ltr" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field label={t('common.currency')} hint={t('inventory.currencyHint')}><input dir="ltr" maxLength={3} value={currency} onChange={e => setCurrency(e.target.value)} /></Field>
      </div>
      <Field label={t('common.description')}><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <PhotoListField label={t('photos.label')} value={photos} onChange={setPhotos} />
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
  const [filter, setFilter] = useState<'all' | 'available' | 'sold'>('all')
  const { data, error, loading, reload, mutate } = useAsync(() => api.get<Item[]>(`/admin/warehouses/${wid}/items?status=all`), [wid])
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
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
      <div className="section-head">
        <h2>{t('inventory.title')}</h2>
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>{t('inventory.add')}</button>
      </div>
      <div className="seg" role="group" aria-label={t('inventory.filter')}>
        {(['all', 'available', 'sold'] as const).map(f => (
          <button key={f} type="button" className={filter === f ? 'is-active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(FILTER_LABEL[f])}
          </button>
        ))}
      </div>
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>{t('inventory.none')}</Empty>}
      <div className="stack">
        {shown.map(it => (
          <article key={it.id} className="card row-card">
            {it.photo_urls[0] ? <img className="thumb-img" src={imageSrc(it.photo_urls[0])} alt="" loading="lazy" /> : <div className="thumb-img thumb-empty" aria-hidden="true" />}
            <div className="grow">
              <h3>{it.name} {it.status === 'sold' ? <Badge tone="sold">{t('item.sold')}</Badge> : <Badge tone="ok">{t('item.available')}</Badge>}</h3>
              <p className="muted small">{t(categoryKey(it.category))} · <bdi>{fmtPrice(it.price, it.currency)}</bdi> · {t('inventory.photos', { count: it.photo_urls.length })}</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(it)}>{t('common.edit')}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(it)} disabled={act.busy}>
                  {it.status === 'sold' ? t('inventory.markAvailable') : t('inventory.markSold')}
                </button>
                {confirmId === it.id ? (
                  <>
                    <span className="small">{t('inventory.confirmDelete', { name: it.name })}</span>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(it.id)} disabled={act.busy}>{act.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={act.busy}>{t('common.keep')}</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(it.id)}>{t('common.delete')}</button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
