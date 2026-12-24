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
  itemId,
  eventId,
  title,
  placeholder,
  bare = false,
  initial = '',
}: {
  itemId?: string
  /** A question about a garage sale. */
  eventId?: string
  title: string
  placeholder: string
  /** Render without the panel and heading, inside a section that has its own. */
  bare?: boolean
  /** Text to start with, e.g. what the visitor searched for. */
  initial?: string
}) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [text, setText] = useState(initial)
  const act = useAction()
  // A plain function, not a component: a component defined here would remount the textarea on every keystroke.
  const box = (children: ReactNode) =>
    bare || !title ? <div className="ask-box">{children}</div> : <section className="ask-plain"><h2>{title}</h2>{children}</section>

  // The thin bar at the top of the home page.
  if (bare && !user) {
    return (
      <a className="ask-bar ask-bar-link" href={loginHref(currentPath())}>
        <span>{t('home.askBar')}</span>
        <span className="ask-bar-go">{t('home.askSignIn')}</span>
      </a>
    )
  }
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
      const body: { item_id?: string; event_id?: string; description: string } = { description }
      if (itemId) body.item_id = itemId
      if (eventId) body.event_id = eventId
      await api.post<VisitorRequest>('/requests', body)
      setText('')
      return t('reqForm.sent')
    })
  }

  return (
    box(<>
      {bare ? (
        <form className="ask-bar" onSubmit={submit} noValidate>
          <input value={text} maxLength={MAX} placeholder={placeholder} aria-label={t('reqForm.message')} onChange={e => setText(e.target.value)} />
          <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? t('common.sending') : t('reqForm.go')}</button>
        </form>
      ) : (
      <form className="form" onSubmit={submit} noValidate>
        {(

          <Field label={t('reqForm.message')} hint={<bdi dir="ltr">{`${text.length} / ${MAX}`}</bdi>}>
            <textarea rows={4} value={text} maxLength={MAX} placeholder={placeholder} onChange={e => setText(e.target.value)} />
          </Field>
        )}
        <div className="form-actions">
          <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.sending') : t('reqForm.send')}</button>
        </div>
        <Msg error={act.error} ok={act.ok} />
      </form>
      )}
      {bare && (act.error || act.ok ? <Msg error={act.error} ok={act.ok} /> : <p className="ask-hint">{t('home.askHint')}</p>)}
    </>)
  )
}
