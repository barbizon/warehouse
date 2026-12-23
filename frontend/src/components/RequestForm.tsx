import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { currentPath, loginHref } from '../router'
import { useSession } from '../session'
import type { VisitorRequest } from '../types'
import { useAction } from '../util'
import { Field, Msg } from './Feedback'

const MAX = 3000

export function RequestForm({
  warehouseSlug,
  itemId,
  title,
  placeholder,
  bare = false,
}: {
  warehouseSlug: string
  itemId?: string
  title: string
  placeholder: string
  /** Render without the panel and heading, inside a section that has its own. */
  bare?: boolean
}) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [text, setText] = useState('')
  const act = useAction()
  // A plain function, not a component: a component defined here would remount the textarea on every keystroke.
  const box = (children: ReactNode) =>
    bare ? <div className="ask-box">{children}</div> : <section className="panel"><h2>{title}</h2>{children}</section>

  if (!user) {
    return (
      box(<>
        <p>
          {rich('reqForm.signInOrRegister', [c => <a href={loginHref(currentPath())}>{c}</a>, c => <a href="#/register">{c}</a>])}
        </p>
      </>)
    )
  }
  if (user.role !== 'visitor') {
    return (
      box(<>
        <p className="muted">{t('reqForm.visitorsOnly')}</p>
      </>)
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const description = text.trim()
    if (!description) return act.fail(t('reqForm.empty'))
    if (description.length > MAX) return act.fail(t('reqForm.tooLong', { max: MAX }))
    return act.run(async () => {
      const body: { warehouse_slug: string; item_id?: string; description: string } = { warehouse_slug: warehouseSlug, description }
      if (itemId) body.item_id = itemId
      await api.post<VisitorRequest>('/requests', body)
      setText('')
      return t('reqForm.sent')
    })
  }

  return (
    box(<>
      <form className="form" onSubmit={submit} noValidate>
        {bare ? (
          <textarea rows={3} value={text} maxLength={MAX} placeholder={placeholder} aria-label={t('reqForm.message')} onChange={e => setText(e.target.value)} />
        ) : (
          <Field label={t('reqForm.message')} hint={<bdi dir="ltr">{`${text.length} / ${MAX}`}</bdi>}>
            <textarea rows={4} value={text} maxLength={MAX} placeholder={placeholder} onChange={e => setText(e.target.value)} />
          </Field>
        )}
        <div className="form-actions">
          <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.sending') : t('reqForm.send')}</button>
          {!bare && <a href="#/requests" className="small">{t('nav.requests')}</a>}
        </div>
        <Msg error={act.error} ok={act.ok} />
      </form>
    </>)
  )
}
