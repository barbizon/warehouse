import { useState } from 'react'
import { api } from '../../api'
import { Empty, Loading } from '../../components/Feedback'
import { PencilIcon } from '../../components/Icons'
import { PromoteDialog, StarIcon, type Target } from '../../components/Promote'
import { getLocale, useI18n } from '../../i18n'
import { promoState, usePromotions } from '../../promotions'
import type { Item, Promotion, Warehouse, WarehouseEvent } from '../../types'
import { useAsync } from '../../util'

const fmt = (iso: string) => new Date(iso).toLocaleString(getLocale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Main admin: warehouses, sales and items shown first on the site for a time window. */
export default function PromotionsTab({ warehouses }: { warehouses: Warehouse[] }) {
  const { t } = useI18n()
  const promos = usePromotions()
  const [editing, setEditing] = useState<Promotion | 'new' | null>(null)
  const targets = useAsync(async () => {
    const [events, items] = await Promise.all([api.get<WarehouseEvent[]>('/events/upcoming'), api.get<Item[]>('/items?status=available&limit=200')])
    const list: Target[] = [
      ...warehouses.filter(w => w.active).map(w => ({ kind: 'warehouse' as const, id: w.id, name: w.name })),
      ...events.map(e => ({ kind: 'sale' as const, id: e.id, name: `${e.title} · ${e.warehouse_name}` })),
      ...items.map(i => ({ kind: 'item' as const, id: i.id, name: `${i.name} · ${i.warehouse_name}` })),
    ]
    return list
  }, [warehouses])

  return (
    <section>
      <button type="button" className="btn btn-ghost btn-sm promo-add" onClick={() => setEditing('new')}><StarIcon /> {t('promo.new')}</button>
      {promos.length === 0 && <Empty>{t('promo.none')}</Empty>}
      <ul className="inv-list">
        {promos.map(p => {
          const state = promoState(p)
          return (
            <li key={p.id} className={`inv-row promo-row is-${state}`}>
              <span className="inv-thumb inv-ic" aria-hidden="true"><StarIcon /></span>
              <div className="inv-main">
                <strong><bdi>{p.target_name}</bdi></strong>
                <span className="muted small">
                  {t(`promo.kind.${p.kind}`)}{p.kind !== 'warehouse' && <> · <bdi>{p.warehouse_name}</bdi></>}
                </span>
                <span className="small"><bdi dir="ltr">{fmt(p.starts_at)} – {fmt(p.ends_at)}</bdi></span>
              </div>
              <div className="inv-actions">
                <span className={`promo-state is-${state}`}>{t(`promo.state.${state}`)}</span>
                <button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label={`${t('common.edit')}: ${p.target_name}`} title={t('common.edit')}><PencilIcon /></button>
              </div>
            </li>
          )
        })}
      </ul>
      {editing === 'new' && (targets.data ? <PromoteDialog choices={targets.data} onClose={() => setEditing(null)} /> : <Loading />)}
      {editing && editing !== 'new' && <PromoteDialog promo={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}
