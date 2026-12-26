import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { isLive, reloadPromotions, usePromotions } from '../promotions'
import type { Promotion, PromotionKind } from '../types'
import { fromLocalInput, toLocalInput, useAction } from '../util'
import { Field, Msg } from './Feedback'

export const StarIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
  </svg>
)

export type Target = { kind: PromotionKind; id: string; name: string }

/** Star button for the main admin: promote this warehouse, sale or item to the front of the lists. */
export function PromoteButton({ kind, id, name }: Target) {
  const { t } = useI18n()
  const promos = usePromotions()
  const [open, setOpen] = useState(false)
  const current = promos.find(p => p.kind === kind && p.target_id === id && isLive(p))
  return (
    <>
      <button type="button" className={current ? 'promo-btn is-on' : 'promo-btn'} aria-pressed={!!current} onClick={() => setOpen(true)}
        aria-label={`${t('promo.promote')}: ${name}`}><StarIcon /><span>{current ? t('promo.promoted') : t('promo.promote')}</span></button>
      {open && <PromoteDialog target={{ kind, id, name }} promo={current} onClose={() => setOpen(false)} />}
    </>
  )
}

const day = 24 * 60 * 60 * 1000

/** Dates for one promotion. With no target it first asks what to promote. */
export function PromoteDialog({ target, promo, onClose, choices }: { target?: Target; promo?: Promotion; onClose: () => void; choices?: Target[] }) {
  const { t } = useI18n()
  const [picked, setPicked] = useState<Target | undefined>(target ?? (promo && { kind: promo.kind, id: promo.target_id, name: promo.target_name }))
  const [starts, setStarts] = useState(toLocalInput(promo?.starts_at ?? new Date().toISOString()))
  const [ends, setEnds] = useState(toLocalInput(promo?.ends_at ?? new Date(Date.now() + 7 * day).toISOString()))
  const act = useAction()
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!picked) return act.fail(t('promo.pickTarget'))
    if (!starts || !ends) return act.fail(t('promo.datesRequired'))
    if (new Date(ends) <= new Date(starts)) return act.fail(t('promo.endAfterStart'))
    return act.run(async () => {
      const body = { kind: picked.kind, target_id: picked.id, starts_at: fromLocalInput(starts), ends_at: fromLocalInput(ends) }
      if (promo) await api.put(`/platform/promotions/${promo.id}`, body)
      else await api.post('/platform/promotions', body)
      await reloadPromotions()
      onClose()
      return ''
    })
  }
  const remove = () => act.run(async () => {
    await api.del(`/platform/promotions/${promo!.id}`)
    await reloadPromotions()
    onClose()
    return ''
  })

  return (
    <div className="promo-backdrop" onClick={onClose}>
      <form className="promo-dialog" role="dialog" aria-modal="true" aria-labelledby="promo-h" onClick={e => e.stopPropagation()} onSubmit={save} noValidate>
        <h2 id="promo-h"><StarIcon /> {promo ? t('promo.edit') : t('promo.new')}</h2>
        {picked && !choices
          ? <p className="promo-target"><span className="promo-kind">{t(`promo.kind.${picked.kind}`)}</span> <bdi>{picked.name}</bdi></p>
          : (
            <Field label={t('promo.what')}>
              <select value={picked ? `${picked.kind}:${picked.id}` : ''} onChange={e => setPicked(choices?.find(c => `${c.kind}:${c.id}` === e.target.value))}>
                <option value="">{t('promo.pickTarget')}</option>
                {(['warehouse', 'sale', 'item'] as const).map(k => {
                  const group = choices?.filter(c => c.kind === k) ?? []
                  return group.length > 0 && (
                    <optgroup key={k} label={t(`promo.kinds.${k}`)}>
                      {group.map(c => <option key={c.id} value={`${c.kind}:${c.id}`}>{c.name}</option>)}
                    </optgroup>
                  )
                })}
              </select>
            </Field>
          )}
        <div className="promo-dates">
          <Field label={t('promo.from')}><input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></Field>
          <Field label={t('promo.to')}><input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
        </div>
        <Msg error={act.error} />
        <div className="promo-buttons">
          <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('promo.save')}</button>
          <button className="btn btn-ghost" type="button" onClick={onClose}>{t('common.cancel')}</button>
          {promo && <button className="link-btn danger promo-remove" type="button" onClick={remove} disabled={act.busy}>{t('promo.remove')}</button>}
        </div>
      </form>
    </div>
  )
}
