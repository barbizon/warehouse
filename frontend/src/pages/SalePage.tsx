import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { Gallery } from '../components/Gallery'
import { WarehouseBox } from '../components/WarehouseBox'
import { SaleMap } from '../components/MapPicker'
import { RequestForm } from '../components/RequestForm'
import { useI18n } from '../i18n'
import type { WarehouseEvent } from '../types'
import { useAsync } from '../util'
import { JustPostedShare, ShareButtons } from '../components/ShareButton'
import { shareText } from '../util'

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
          <JustPostedShare kind="sale" id={ev.id} title={ev.title} text={shareText(ev.title, '', ev.description)} />
          <div className="sale-info"><EventCard event={ev} noImage /></div>
          <ShareButtons kind="sale" id={ev.id} title={ev.title} text={shareText(ev.title, '', ev.description)} />
          {ev.lat != null && ev.lng != null ? <SaleMap lat={ev.lat} lng={ev.lng} address={ev.address} /> : ev.address && <p className="sale-address">{ev.address}</p>}
          <WarehouseBox slug={ev.warehouse_slug} name={ev.warehouse_name} showHours={!!ev.starts_at} />
        </div>
      </div>
      {ev.questions_allowed && ev.status !== 'cancelled' && <RequestForm eventId={ev.id} warehouseId={ev.warehouse_id} title={t('sale.askTitle')} placeholder={t('sale.askPlaceholder')} />}
    </>
  )
}
