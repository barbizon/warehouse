import { api } from '../api'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemBrowser } from '../components/ItemBrowser'
import { useI18n } from '../i18n'
import type { Item, Warehouse } from '../types'
import { useAsync } from '../util'

export default function Collection({ slug }: { slug: string }) {
  const { t } = useI18n()
  const data = useAsync(async () => {
    const [w, items, sold] = await Promise.all([
      api.get<Warehouse>(`/warehouses/${slug}`),
      api.get<Item[]>(`/warehouses/${slug}/items`),
      api.get<Item[]>(`/warehouses/${slug}/items?status=sold`),
    ])
    return { w, items, sold }
  }, [slug])

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error || t('wh.notFound')} onRetry={data.reload} />
  const { w, items, sold } = data.data

  return (
    <>
      <header className="page-head">
        <h1>{w.name}</h1>
      </header>
      <ItemBrowser items={items} sold={sold} />
    </>
  )
}
