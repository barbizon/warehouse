import { useState } from 'react'
import { Empty, Msg } from '../../components/Feedback'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import { api } from '../../api'
import { reloadPromotions } from '../../promotions'
import { useAction } from '../../util'
import { PromoteDialog, StarIcon } from '../../components/Promote'
import { getLocale, useI18n } from '../../i18n'
import { promoState, usePromotions } from '../../promotions'
import type { Promotion } from '../../types'

const fmt = (iso: string) => new Date(iso).toLocaleString(getLocale(), { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Main admin: warehouses, sales and items shown first on the site for a time window. */
export default function PromotionsTab() {
  const { t } = useI18n()
  const promos = usePromotions()
  const [editing, setEditing] = useState<Promotion | null>(null)
  const act = useAction()
  // Stop ends a running promotion now; the row stays in the list as ended.
  const stop = (p: Promotion) => act.run(async () => {
    await api.put(`/platform/promotions/${p.id}`, { kind: p.kind, target_id: p.target_id, starts_at: p.starts_at, ends_at: new Date().toISOString() })
    await reloadPromotions()
    return ''
  })
  const remove = (p: Promotion) => act.run(async () => {
    await api.del(`/platform/promotions/${p.id}`)
    await reloadPromotions()
    return ''
  })
  return (
    <section>
      {promos.length === 0 && <Empty>{t('promo.none')}</Empty>}
      <Msg error={act.error} />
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
                {state === 'active' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => stop(p)} disabled={act.busy}>{t('promo.stop')}</button>}
                {state !== 'ended' && <button type="button" className="icon-btn" onClick={() => setEditing(p)} aria-label={`${t('common.edit')}: ${p.target_name}`} title={t('common.edit')}><PencilIcon /></button>}
                <button type="button" className="icon-btn" onClick={() => remove(p)} disabled={act.busy} aria-label={`${t('common.delete')}: ${p.target_name}`} title={t('common.delete')}><TrashIcon /></button>
              </div>
            </li>
          )
        })}
      </ul>
      {editing && <PromoteDialog promo={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}
