import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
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
}: {
  warehouseSlug: string
  itemId?: string
  title: string
  placeholder: string
}) {
  const { user } = useSession()
  const [text, setText] = useState('')
  const act = useAction()

  if (!user) {
    return (
      <section className="panel">
        <h2>{title}</h2>
        <p>
          <a href={loginHref(currentPath())}>Sign in</a> or <a href="#/register">create an account</a> to send a request.
        </p>
      </section>
    )
  }
  if (user.role !== 'visitor') {
    return (
      <section className="panel">
        <h2>{title}</h2>
        <p className="muted">Requests are sent from visitor accounts.</p>
      </section>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const description = text.trim()
    if (!description) return act.fail('Please describe what you are looking for.')
    if (description.length > MAX) return act.fail(`Please keep it under ${MAX} characters.`)
    return act.run(async () => {
      const body: { warehouse_slug: string; item_id?: string; description: string } = { warehouse_slug: warehouseSlug, description }
      if (itemId) body.item_id = itemId
      await api.post<VisitorRequest>('/requests', body)
      setText('')
      return 'Sent! The warehouse will reply here — see My requests.'
    })
  }

  return (
    <section className="panel">
      <h2>{title}</h2>
      <form className="form" onSubmit={submit} noValidate>
        <Field label="Your message" hint={`${text.length} / ${MAX}`}>
          <textarea rows={4} value={text} maxLength={MAX} placeholder={placeholder} onChange={e => setText(e.target.value)} />
        </Field>
        <div className="form-actions">
          <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Sending…' : 'Send request'}</button>
          <a href="#/requests" className="small">My requests</a>
        </div>
        <Msg error={act.error} ok={act.ok} />
      </form>
    </section>
  )
}
