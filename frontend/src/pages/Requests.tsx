import { useEffect, useState } from 'react'
import { api, imageSrc } from '../api'
import { Badge, Empty, ErrorBox, Loading, Msg } from '../components/Feedback'
import { disablePush, enablePush, getPushState } from '../push'
import type { PushState } from '../push'
import { loginHref } from '../router'
import { useSession } from '../session'
import type { VisitorRequest } from '../types'
import { fmtDate, fmtPrice, useAction, useAsync } from '../util'

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: 'This browser does not support push notifications.',
  unconfigured: 'Push notifications are not configured for this site.',
  blocked: 'Notifications are blocked for this site. Allow them in your browser settings, then reload.',
  disabled: 'Get a notification when a warehouse replies to a request.',
  enabled: 'Notifications are on for this device.',
}

function PushPanel() {
  const [state, setState] = useState<PushState | null>(null)
  const toggle = useAction()
  const test = useAction()

  const refresh = () => getPushState().then(setState, () => setState('unsupported'))
  useEffect(() => {
    refresh()
  }, [])

  const enable = () =>
    toggle.run(async () => {
      await enablePush()
      await refresh()
      return 'Notifications enabled.'
    })
  const disable = () =>
    toggle.run(async () => {
      await disablePush()
      await refresh()
      return 'Notifications turned off.'
    })
  const sendTest = () =>
    test.run(async () => {
      await api.post('/push/test')
      return 'Test notification sent — it should arrive in a moment.'
    })

  return (
    <section className="panel" aria-labelledby="push-h">
      <h2 id="push-h">Notifications</h2>
      {state === null ? <p className="muted">Checking…</p> : <p>{PUSH_TEXT[state]}</p>}
      {state === 'disabled' && (
        <>
          <button type="button" className="btn" onClick={enable} disabled={toggle.busy}>
            {toggle.busy ? 'Enabling…' : 'Enable notifications'}
          </button>
          <p className="muted small">On iPhone or iPad, first use Share → “Add to Home Screen”, then open the site from the Home Screen icon and enable notifications there.</p>
        </>
      )}
      {state === 'enabled' && (
        <div className="row">
          <button type="button" className="btn" onClick={sendTest} disabled={test.busy}>
            {test.busy ? 'Sending…' : 'Send test notification'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={disable} disabled={toggle.busy}>Turn off</button>
        </div>
      )}
      <Msg error={toggle.error} ok={toggle.ok} />
      <Msg error={test.error} ok={test.ok} />
    </section>
  )
}

const STATUS_TONE = { pending: 'warn', answered: 'ok', closed: 'muted' } as const
const STATUS_LABEL = { pending: 'Waiting for reply', answered: 'Answered', closed: 'Closed' } as const

export default function Requests() {
  const { user } = useSession()
  const { data, error, loading, reload } = useAsync(() => (user?.role === 'visitor' ? api.get<VisitorRequest[]>('/me/requests') : Promise.resolve([])), [user?.id])

  if (!user) {
    return (
      <>
        <h1>My requests</h1>
        <p><a href={loginHref('/requests')}>Sign in</a> to see your requests and the warehouses' replies.</p>
      </>
    )
  }
  if (user.role !== 'visitor') {
    return (
      <>
        <h1>My requests</h1>
        <p className="muted">Staff accounts manage requests from the <a href="#/admin">admin area</a>.</p>
      </>
    )
  }

  return (
    <>
      <header className="page-head"><h1>My requests</h1></header>
      <PushPanel />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>You haven't sent any requests yet. Open a warehouse and use “Looking for something?”.</Empty>}
      <div className="stack">
        {data?.map(r => (
          <article key={r.id} className="card request">
            <p className="eyebrow">
              <a href={`#/w/${r.warehouse_slug}`}>{r.warehouse_name}</a> · {fmtDate(r.created_at)} · <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
            </p>
            {r.item && <p className="small">About: <a href={`#/item/${r.item.id}`}>{r.item.name}</a></p>}
            <p className="prewrap">{r.description}</p>
            {r.reply && (
              <div className="reply">
                <p className="eyebrow">Reply · {fmtDate(r.reply.updated_at)}</p>
                <p className="prewrap">{r.reply.message}</p>
                {r.reply.price !== null && <p className="price">{fmtPrice(r.reply.price, r.reply.currency)}</p>}
                {r.reply.photo_url && <img className="reply-img" src={imageSrc(r.reply.photo_url)} alt="Photo from the warehouse" loading="lazy" />}
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  )
}
