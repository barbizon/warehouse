import { api, imageSrc } from '../api'
import { Badge, Empty, ErrorBox, Loading } from '../components/Feedback'
import { PushPanel } from '../components/PushPanel'
import { useI18n } from '../i18n'
import { loginHref } from '../router'
import { useSession } from '../session'
import type { VisitorRequest } from '../types'
import { fmtDate, fmtPrice, useAsync } from '../util'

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
        <p className="muted">{rich('requests.staff', [c => <a href="#/admin/requests">{c}</a>])}</p>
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
              {r.warehouse_slug ? <a href={`#/w/${r.warehouse_slug}`}>{r.warehouse_name}</a> : t('requests.general')} · {fmtDate(r.created_at)} · <Badge tone={STATUS_TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
            </p>
            {r.item && <p className="small">{rich('requests.about', [c => <a href={`#/item/${r.item!.id}`}><bdi>{c}</bdi></a>], { name: r.item.name })}</p>}
            {r.sale && <p className="small">{rich('requests.about', [c => <a href={`#/sale/${r.sale!.id}`}><bdi>{c}</bdi></a>], { name: r.sale.name })}</p>}
            <p className="prewrap" dir="auto">{r.description}</p>
            {r.replies.length === 0 && r.status !== 'closed' && <p className="muted small">{t('requests.waiting')}</p>}
            {r.replies.map(rp => (
              <div key={rp.warehouse_slug} className="reply">
                <p className="eyebrow">{t('requests.replyFrom', { name: rp.warehouse_name, date: fmtDate(rp.updated_at) })}</p>
                <p className="prewrap" dir="auto">{rp.message}</p>
                {rp.price !== null && <p className="price"><bdi>{fmtPrice(rp.price, rp.currency)}</bdi></p>}
                {rp.photo_url && <img className="reply-img" src={imageSrc(rp.photo_url)} alt={t('requests.replyPhotoAlt')} loading="lazy" />}
              </div>
            ))}
          </article>
        ))}
      </div>
    </>
  )
}
