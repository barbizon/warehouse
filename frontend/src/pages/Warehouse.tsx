import { api, imageSrc } from '../api'
import { EventCard } from '../components/EventCard'
import { WarehouseLogo } from '../components/WarehouseLogo'
import { LogoUpload } from '../components/LogoUpload'
import { navigate } from '../router'
import type { User } from '../types'
import { ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { RateSeller, TrustedBadge } from '../components/Trust'
import { useSession } from '../session'
import { HoursTable, OpenStatus } from '../components/OpenStatus'
import type { OpenRange } from '../hours'
import type { Item, Warehouse, WarehouseEvent } from '../types'
import { fmtDate, useAsync } from '../util'

type Data = { w: Warehouse; events: WarehouseEvent[]; items: Item[]; sold: Item[]; hours: OpenRange[] }

export default function WarehousePage({ slug }: { slug: string }) {
  const { t } = useI18n()
  const { user, updateUser } = useSession()
  const { data, error, loading, reload } = useAsync<Data>(async () => {
    const [w, events, items, sold, hours] = await Promise.all([
      api.get<Warehouse>(`/warehouses/${slug}`),
      api.get<WarehouseEvent[]>(`/warehouses/${slug}/events`),
      api.get<Item[]>(`/warehouses/${slug}/items?status=available`),
      api.get<Item[]>(`/warehouses/${slug}/items?status=sold`),
      api.get<OpenRange[]>(`/warehouses/${slug}/hours`),
    ])
    return { w, events, items, sold, hours }
  }, [slug])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('wh.notFound')} onRetry={reload} />
  const { w, events, items, sold, hours } = data
  // The warehouse's owner (or the main admin) edits it from here: logo straight away, the rest in the admin profile.
  const mine = user?.role === 'superadmin' || (user?.role === 'owner' && !!user.warehouses?.some(x => x.id === w.id))
  const editProfile = async () => {
    if (user?.role === 'owner' && user.warehouse_id !== w.id) updateUser(await api.put<User>('/me/warehouse', { warehouse_id: w.id }))
    navigate(user?.role === 'superadmin' ? `/admin?tab=profile&w=${w.id}` : '/admin?tab=profile')
  }

  return (
    <>
      <header className="page-head">
        <div className="wh-title">
          {mine ? <LogoUpload url={w.logo_url} onPicked={async url => {
            await api.put(`/admin/warehouses/${w.id}`, { name: w.name, tagline: w.tagline, description: w.description, address: w.address, logo_url: url })
            reload()
          }} /> : w.logo_url && <WarehouseLogo url={w.logo_url} className="is-lg" />}
          <h1>{w.name}</h1>
          {mine && <button type="button" className="icon-btn wh-edit" aria-label={t('profile.edit')} title={t('profile.edit')} onClick={editProfile}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m14 6 4 4" /></svg>
          </button>}
        </div>
        {w.trusted && <TrustedBadge />}
        {w.tagline && <p className="tagline"><bdi>{w.tagline}</bdi></p>}
        {w.address && <p className="muted"><bdi>{w.address}</bdi></p>}
        <OpenStatus hours={hours} />
        <HoursTable hours={hours} />
        {w.description && <p className="prewrap lede" dir="auto">{w.description}</p>}
        <RateSeller slug={w.slug} own={user?.warehouse_id === w.id} />
      </header>

      {events.length > 0 && (
        <section className="home-sec" aria-labelledby="ev-h">
          <h2 id="ev-h" className="home-label is-sale">{t('home.salesLabel')}</h2>
          <div className="sale-grid">
            {events.map(e => <EventCard key={e.id} event={e} tile />)}
          </div>
        </section>
      )}

      {(items.length > 0 || sold.length > 0) && (
        <section className="home-sec" aria-labelledby="col-h">
          <div className="home-head">
            <h2 id="col-h" className={items.length > 0 ? 'home-label is-items' : 'home-label is-sold'}>{t(items.length > 0 ? 'home.fresh' : 'sold.recent')}</h2>
            {sold.length > 0 && <a className="more-link is-sold" href={`#/w/${w.slug}/sold`}>{t('sold.link', { count: sold.length })}</a>}
          </div>
          <div className="grid grid-items">
            {(items.length > 0 ? items : sold.slice(0, 8)).map(i => <ItemCard key={i.id} item={i} />)}
          </div>
        </section>
      )}

      <RequestForm title={t('wh.lookingTitle')} placeholder={t('wh.lookingPlaceholder')} />
    </>
  )
}
