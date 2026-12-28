import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import type { StoreApplication } from '../types'
import { useAction, useAsync } from '../util'
import { Field, Msg } from './Feedback'

/** Account page: a visitor asks to open a warehouse (an owner: one more, up to `more`), then sees whether it is waiting or was declined. */
export function StoreApply({ more }: { more?: number }) {
  const { t } = useI18n()
  const { data, reload } = useAsync(() => api.get<StoreApplication | null>('/me/store-application'), [])
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const act = useAction()

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('storeApply.enterName'))
    return act.run(async () => {
      await api.post('/me/store-application', { store_name: name.trim(), note: note.trim() })
      setOpen(false)
      reload()
    })
  }

  if (data?.status === 'pending') {
    return <p className="store-apply-state small">{t('storeApply.waiting', { name: data.store_name })}</p>
  }
  return (
    <div className="store-apply">
      {data?.status === 'declined' && !open && <p className="muted small">{t('storeApply.declined', { name: data.store_name })}{data.decline_reason && <> {t('history.reason')}: <bdi>{data.decline_reason}</bdi></>}</p>}
      {open ? (
        <form className="form" onSubmit={send} noValidate>
          <p className="small">{t('storeApply.lede')}</p>
          <Field label={t('storeApply.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
          <Field label={t('storeApply.note')}><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={t('storeApply.notePh')} /></Field>
          <div className="form-actions">
            <button className="btn" type="submit" disabled={act.busy}>{t('storeApply.send')}</button>
            <button className="btn btn-ghost" type="button" onClick={() => setOpen(false)}>{t('common.cancel')}</button>
          </div>
          <Msg error={act.error} />
        </form>
      ) : (
        <button type="button" className="store-apply-open" onClick={() => setOpen(true)}>
          <span className="store-apply-ic" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9h16l-1-4H5z" /><path d="M5 9v11h14V9" /><path d="M10 20v-5h4v5" /></svg>
          </span>
          <span><strong>{t(more ? 'storeApply.openMore' : 'storeApply.open')}</strong><span className="muted small">{more ? t('storeApply.openMoreHint', { n: more }) : t('storeApply.openHint')}</span></span>
        </button>
      )}
    </div>
  )
}
