import { api, imageSrc } from '../api'
import { Badge, Empty, ErrorBox, Loading } from '../components/Feedback'
import { PushPanel } from '../components/PushPanel'
import StaffRequests from './StaffRequests'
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
  const { data, error, loading, reload } = useAsync(() => (user ? api.get<VisitorRequest[]>('/me/requests') : Promise.resolve([])), [user?.id])

  if (!user) {
    return (
      <>
        <h1>{t('requests.title')}</h1>
        <p>{rich('requests.signInPrompt', [c => <a href={loginHref('/requests')}>{c}</a>])}</p>
      </>
    )
  }
  // Staff see the questions they asked, then the requests they answer.
  if (user.role !== 'visitor') return <StaffRequests embedded mine={data ? (data.length > 0 ? <MyList list={data} /> : <Empty>{t('requests.empty')}</Empty>) : <Loading />} />

  return (
    <>
      <header className="page-head"><h1>{t('requests.title')}</h1></header>
      <PushPanel />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('requests.empty')}</Empty>}
      {data && <MyList list={data} />}
    </>
  )
}

function MyList({ list }: { list: VisitorRequest[] }) {
  const { t } = useI18n()
  return (
    <div className="req-list">
        {list.map(r => (
          <article key={r.id} className="req">
            <div className="req-top">
              <span className="req-meta muted small">
                {r.item ? <a href={`#/item/${r.item.id}`}><bdi>{r.item.name}</bdi></a>
                  : r.sale ? <a href={`#/sale/${r.sale.id}`}><bdi>{r.sale.name}</bdi></a>
                  : t('requests.general')} · {fmtDate(r.created_at)}
              </span>
              <Badge tone={STATUS_TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
            </div>
            <p className="req-text req-bubble prewrap" dir="auto">{r.description}</p>
            {r.replies.map(rp => (
              <div key={rp.warehouse_slug} className="req-reply">
                <p className="req-meta muted small">
                  {t('requests.replyFrom', { name: rp.warehouse_name, date: fmtDate(rp.updated_at) })}
                  {rp.price !== null && <span className="price-chip"><bdi>{fmtPrice(rp.price, rp.currency)}</bdi></span>}
                </p>
                <p className="prewrap" dir="auto">{rp.message}</p>
                {rp.photo_url && <img className="reply-img" src={imageSrc(rp.photo_url)} alt={t('requests.replyPhotoAlt')} loading="lazy" />}
              </div>
            ))}
          </article>
        ))}
    </div>
  )
}
