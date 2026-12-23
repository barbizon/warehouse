import { api, imageSrc } from '../api'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import { WarehouseNav } from '../components/WarehouseNav'
import type { Announcement, Warehouse } from '../types'
import { fmtDate, useAsync } from '../util'

export default function News({ slug }: { slug: string }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(async () => {
    const [w, news] = await Promise.all([api.get<Warehouse>(`/warehouses/${slug}`), api.get<Announcement[]>(`/warehouses/${slug}/announcements`)])
    return { w, news }
  }, [slug])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('wh.notFound')} onRetry={reload} />

  return (
    <>
      <header className="page-head">
        <p className="eyebrow"><a href={`#/w/${slug}`}>{data.w.name}</a></p>
        <h1>{t('news.title')}</h1>
      </header>
      <WarehouseNav slug={slug} current="news" />
      {data.news.length === 0 && <Empty>{t('wh.noNews')}</Empty>}
      <div className="stack">
        {data.news.map(n => (
          <article key={n.id} className="card news">
            {n.image_url && <img className="event-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
            <div>
              <p className="eyebrow">{fmtDate(n.published_at)}</p>
              <h3>{n.title}</h3>
              <p className="prewrap" dir="auto">{n.body}</p>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
