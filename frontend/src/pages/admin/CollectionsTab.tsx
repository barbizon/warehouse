import { useState } from 'react'
import { api } from '../../api'
import { CATEGORIES, categoryKey } from '../../categories'
import { reloadCollections } from '../../collections'
import { Empty, Msg } from '../../components/Feedback'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import { useI18n } from '../../i18n'
import type { Collection } from '../../types'
import { useAction, useAsync } from '../../util'

const blank: Collection = { id: '', slug: '', name: '', tagline: '', categories: [], color: '#2a6f97', active: true }

/** Main admin: category pages, each a few item types with their own name, link and colour. */
export default function CollectionsTab() {
  const { t } = useI18n()
  const data = useAsync(() => api.get<Collection[]>('/platform/collections'), [])
  const [editing, setEditing] = useState<Collection | null>(null)
  const act = useAction()
  const done = async () => { data.reload(); await reloadCollections() }
  const save = (c: Collection) => act.run(async () => {
    if (c.id) await api.put(`/platform/collections/${c.id}`, c)
    else await api.post('/platform/collections', c)
    setEditing(null)
    await done()
    return t('col.saved')
  })
  const remove = (c: Collection) => act.run(async () => {
    await api.del(`/platform/collections/${c.id}`)
    await done()
    return ''
  })
  const list = data.data ?? []
  return (
    <section>
      <p className="muted small">{t('col.help')}</p>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing({ ...blank })}>+ {t('col.new')}</button>
      <Msg error={act.error} ok={act.ok} />
      {data.data && list.length === 0 && <Empty>{t('col.empty')}</Empty>}
      <ul className="inv-list">
        {list.map(c => (
          <li key={c.id} className="inv-row">
            <span className="inv-thumb col-swatch" style={{ background: c.color }} aria-hidden="true" />
            <div className="inv-main">
              <strong><bdi>{c.name}</bdi>{!c.active && <span className="muted small"> · {t('col.off')}</span>}</strong>
              <span className="muted small">{c.categories.map(k => t(categoryKey(k))).join(' · ')}</span>
              <a className="small" href={`#/c/${c.slug}`}><bdi dir="ltr">#/c/{c.slug}</bdi></a>
            </div>
            <div className="inv-actions">
              <button type="button" className="icon-btn" onClick={() => setEditing(c)} aria-label={`${t('common.edit')}: ${c.name}`} title={t('common.edit')}><PencilIcon /></button>
              <button type="button" className="icon-btn" onClick={() => remove(c)} disabled={act.busy} aria-label={`${t('common.delete')}: ${c.name}`} title={t('common.delete')}><TrashIcon /></button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <CollectionForm value={editing} busy={act.busy} onSave={save} onCancel={() => setEditing(null)} />}
    </section>
  )
}

function CollectionForm({ value, busy, onSave, onCancel }: { value: Collection; busy: boolean; onSave: (c: Collection) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [c, setC] = useState(value)
  const set = (patch: Partial<Collection>) => setC(v => ({ ...v, ...patch }))
  const toggle = (k: string) => set({ categories: c.categories.includes(k) ? c.categories.filter(x => x !== k) : [...c.categories, k] })
  return (
    <form className="card col-form" onSubmit={e => { e.preventDefault(); onSave(c) }}>
      <label>{t('col.name')}<input value={c.name} onChange={e => set({ name: e.target.value })} required maxLength={60} /></label>
      <label>{t('col.slug')}<input dir="ltr" value={c.slug} onChange={e => set({ slug: e.target.value.toLowerCase() })} required pattern="[a-z0-9][a-z0-9\-]{1,39}" /></label>
      <label>{t('col.tagline')}<input value={c.tagline} onChange={e => set({ tagline: e.target.value })} maxLength={120} /></label>
      <fieldset>
        <legend>{t('col.categories')}</legend>
        <div className="col-cats">
          {CATEGORIES.filter(k => k !== 'unspecified').map(k => (
            <label key={k} className="check"><input type="checkbox" checked={c.categories.includes(k)} onChange={() => toggle(k)} /> {t(categoryKey(k))}</label>
          ))}
        </div>
      </fieldset>
      <label className="col-color">{t('col.color')}<input type="color" value={c.color} onChange={e => set({ color: e.target.value })} /></label>
      <label className="check"><input type="checkbox" checked={c.active} onChange={e => set({ active: e.target.checked })} /> {t('col.active')}</label>
      <div className="row-actions">
        <button type="submit" className="btn" disabled={busy || c.categories.length === 0}>{t('common.save')}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}
