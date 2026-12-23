import { useEffect, useState } from 'react'
import { api, imageSrc } from '../api'
import { Badge, Empty, ErrorBox, Loading, Msg } from '../components/Feedback'
import { useI18n } from '../i18n'
import { disablePush, enablePush, getPushState } from '../push'
import type { Key } from '../i18n'
import type { PushState } from '../push'
import { loginHref } from '../router'
import { useSession } from '../session'
import type { VisitorRequest } from '../types'
import { fmtDate, fmtPrice, useAction, useAsync } from '../util'

const PUSH_TEXT = {
  unsupported: 'push.unsupported',
  unconfigured: 'push.unconfigured',
  blocked: 'push.blocked',
  disabled: 'push.disabled',
  enabled: 'push.enabled',
} as const satisfies Record<PushState, Key>

function PushPanel() {
  const { t } = useI18n()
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
      return t('push.nowOn')
    })
  const disable = () =>
    toggle.run(async () => {
      await disablePush()
      await refresh()
      return t('push.nowOff')
    })
  const sendTest = () =>
    test.run(async () => {
      await api.post('/push/test')
      return t('push.testSent')
    })

  return (
    <section className="panel" aria-labelledby="push-h">
      <h2 id="push-h">{t('push.title')}</h2>
      {state === null ? <p className="muted">{t('push.checking')}</p> : <p>{t(PUSH_TEXT[state])}</p>}
      {state === 'disabled' && (
        <>
          <button type="button" className="btn" onClick={enable} disabled={toggle.busy}>
            {toggle.busy ? t('push.enabling') : t('push.enable')}
          </button>
          <p className="muted small">{t('push.iphone')}</p>
        </>
      )}
      {state === 'enabled' && (
        <div className="row">
          <button type="button" className="btn" onClick={sendTest} disabled={test.busy}>
            {test.busy ? t('common.sending') : t('push.test')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={disable} disabled={toggle.busy}>{t('push.turnOff')}</button>
        </div>
      )}
      <Msg error={toggle.error} ok={toggle.ok} />
      <Msg error={test.error} ok={test.ok} />
    </section>
  )
}

const STATUS_TONE = { pending: 'warn', answered: 'ok', closed: 'muted' } as const
const STATUS_LABEL = { pending: 'rstatus.pending', answered: 'rstatus.answered', closed: 'rstatus.closed' } as const

export default function Requests() {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const { data, error, loading, reload } = useAsync(() => (user?.role === 'visitor' ? api.get<VisitorRequest[]>('/me/requests') : Promise.resolve([])), [user?.id])

  if (!user) {
    return (
      <>
        <h1>{t('requests.title')}</h1>
        <p>{rich('requests.signInPrompt', [c => <a href={loginHref('/requests')}>{c}</a>])}</p>
      </>
    )
  }
  if (user.role !== 'visitor') {
    return (
      <>
        <h1>{t('requests.title')}</h1>
        <p className="muted">{rich('requests.staff', [c => <a href="#/admin">{c}</a>])}</p>
      </>
    )
  }

  return (
    <>
      <header className="page-head"><h1>{t('requests.title')}</h1></header>
      <PushPanel />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('requests.empty')}</Empty>}
      <div className="stack">
        {data?.map(r => (
          <article key={r.id} className="card request">
            <p className="eyebrow">
              <a href={`#/w/${r.warehouse_slug}`}>{r.warehouse_name}</a> · {fmtDate(r.created_at)} · <Badge tone={STATUS_TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
            </p>
            {r.item && <p className="small">{rich('requests.about', [c => <a href={`#/item/${r.item!.id}`}><bdi>{c}</bdi></a>], { name: r.item.name })}</p>}
            <p className="prewrap" dir="auto">{r.description}</p>
            {r.reply && (
              <div className="reply">
                <p className="eyebrow">{t('requests.reply', { date: fmtDate(r.reply.updated_at) })}</p>
                <p className="prewrap" dir="auto">{r.reply.message}</p>
                {r.reply.price !== null && <p className="price"><bdi>{fmtPrice(r.reply.price, r.reply.currency)}</bdi></p>}
                {r.reply.photo_url && <img className="reply-img" src={imageSrc(r.reply.photo_url)} alt={t('requests.replyPhotoAlt')} loading="lazy" />}
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  )
}
