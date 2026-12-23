import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PhotoListField } from '../../components/ImageFields'
import type { Item } from '../../types'
import { fmtPrice, parsePrice, useAction, useAsync } from '../../util'

function ItemForm({ wid, item, categories, onDone, onCancel }: { wid: string; item: Item | null; categories: string[]; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(item?.name ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [category, setCategory] = useState(item?.category ?? '')
  const [price, setPrice] = useState(item?.price != null ? String(item.price) : '')
  const [currency, setCurrency] = useState(item?.currency ?? '')
  const [photos, setPhotos] = useState<string[]>(item?.photo_urls ?? [])
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail('Name is required.')
    if (!category.trim()) return act.fail('Category is required.')
    const p = parsePrice(price)
    if (p.error) return act.fail(p.error)
    return act.run(async () => {
      const body: Record<string, unknown> = { name: name.trim(), description: description.trim(), category: category.trim(), price: p.value, photo_urls: photos }
      if (currency.trim()) body.currency = currency.trim().toUpperCase()
      if (item) await api.put<Item>(`/admin/warehouses/${wid}/items/${item.id}`, body)
      else await api.post<Item>(`/admin/warehouses/${wid}/items`, body)
      onDone()
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <h3>{item ? 'Edit item' : 'New item'}</h3>
      <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Category">
        <input list="item-categories" value={category} onChange={e => setCategory(e.target.value)} placeholder="Furniture, Plates, Decorations…" />
      </Field>
      <datalist id="item-categories">
        {categories.map(c => <option key={c} value={c} />)}
      </datalist>
      <div className="two">
        <Field label="Price" hint="Leave empty for “price on request”"><input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field label="Currency" hint="Optional, e.g. EUR"><input maxLength={3} value={currency} onChange={e => setCurrency(e.target.value)} /></Field>
      </div>
      <Field label="Description"><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <PhotoListField label="Photos" value={photos} onChange={setPhotos} />
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save item'}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>Cancel</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function Inventory({ wid }: { wid: string }) {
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
    const cats = Array.from(new Set((data ?? []).map(i => i.category).filter(Boolean)))
    return (
      <ItemForm
        wid={wid}
        item={editing === 'new' ? null : editing}
        categories={cats}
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
        <h2>Inventory</h2>
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>+ New item</button>
      </div>
      <div className="seg" role="group" aria-label="Filter items">
        {(['all', 'available', 'sold'] as const).map(f => (
          <button key={f} type="button" className={filter === f ? 'is-active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>No items here yet.</Empty>}
      <div className="stack">
        {shown.map(it => (
          <article key={it.id} className="card row-card">
            {it.photo_urls[0] ? <img className="thumb-img" src={imageSrc(it.photo_urls[0])} alt="" loading="lazy" /> : <div className="thumb-img thumb-empty" aria-hidden="true" />}
            <div className="grow">
              <h3>{it.name} {it.status === 'sold' ? <Badge tone="sold">Sold</Badge> : <Badge tone="ok">Available</Badge>}</h3>
              <p className="muted small">{it.category} · {fmtPrice(it.price, it.currency)} · {it.photo_urls.length} photo{it.photo_urls.length === 1 ? '' : 's'}</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(it)}>Edit</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(it)} disabled={act.busy}>
                  {it.status === 'sold' ? 'Mark available' : 'Mark sold'}
                </button>
                {confirmId === it.id ? (
                  <>
                    <span className="small">Delete “{it.name}”?</span>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(it.id)} disabled={act.busy}>{act.busy ? 'Deleting…' : 'Yes, delete'}</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={act.busy}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(it.id)}>Delete</button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
