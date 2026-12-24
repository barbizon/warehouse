import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { Gallery } from '../components/Gallery'
import { useI18n } from '../i18n'
import type { WarehouseEvent } from '../types'
import { useAsync } from '../util'

// A garage sale: many things in several photos, prices set on the spot.
export default function SalePage({ id }: { id: string }) {
  const { t } = useI18n()
  const { data: ev, error, loading, reload } = useAsync(() => api.get<WarehouseEvent>(`/events/${id}`), [id])

  if (loading && !ev) return <Loading />
  if (error || !ev) return <ErrorBox message={error || t('sale.notFound')} onRetry={reload} />

  return (
    <>
      <div className="item-detail">
        <Gallery urls={ev.photo_urls} alt={ev.title} />
        <div>
          <EventCard event={{ ...ev, image_url: '' }} />
          <p className="sale-note">{t('sale.pricesOnSite')}</p>
        </div>
      </div>
    </>
  )
}
