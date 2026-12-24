import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../api'
import { markAsked } from '../asked'
import { useI18n } from '../i18n'
import { currentPath, loginHref } from '../router'
import { useSession } from '../session'
import type { VisitorRequest } from '../types'
import { useAction } from '../util'
import { Msg } from './Feedback'

const MAX = 3000

/** Sent: a green check draws itself in the middle of the screen, then fades. */
function SentCheck({ text }: { text: string }) {
  return (
    <div className="sent-overlay" role="status">
      <div className="sent-card">
        <svg className="sent-svg" viewBox="0 0 52 52" aria-hidden="true">
          <circle className="sent-circle" cx="26" cy="26" r="24" />
          <path className="sent-tick" d="M15 27l7 7 15-16" />
        </svg>
        <p>{text}</p>
      </div>
    </div>
  )
}

export function RequestForm({
  itemId,
  eventId,
  title,
  placeholder,
  bare = false,
  initial = '',
  warehouseId,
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
  /** The warehouse the item or sale belongs to: its own owner does not ask about it. */
  warehouseId?: string
}) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [text, setText] = useState(initial)
  const act = useAction()
  // The "sent" note shows briefly, then the box is ready for the next question.
  useEffect(() => {
    if (!act.ok) return
    const id = setTimeout(act.reset, 2200)
    return () => clearTimeout(id)
  }, [act.ok, act.reset])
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
  // Anyone signed in may ask, except an owner about their own warehouse.
  if (user.role === 'owner' && warehouseId && user.warehouse_id === warehouseId) return null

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
      if (itemId) markAsked(itemId)
      if (eventId) markAsked(eventId)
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
      <>
      <form className="compose" onSubmit={submit} noValidate>
        <textarea rows={3} value={text} maxLength={MAX} placeholder={placeholder} aria-label={title || t('reqForm.message')} onChange={e => setText(e.target.value)} />
        <div className="compose-foot">
          {text.length > MAX * 0.8 && <span className="muted small"><bdi dir="ltr">{`${text.length} / ${MAX}`}</bdi></span>}
          <button className="compose-send" type="submit" disabled={act.busy || !text.trim()}>{act.busy ? t('common.sending') : t('reqForm.send')}</button>
        </div>
      </form>
      <Msg error={act.error} />
      {act.ok && <SentCheck text={act.ok} />}
      </>
      )}
      {act.ok && bare && <SentCheck text={act.ok} />}
      {bare && (act.ok ? null
        : act.error ? <Msg error={act.error} /> : <p className="ask-hint">{t('home.askHint')}</p>)}
    </>)
  )
}
