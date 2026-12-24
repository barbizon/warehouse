import { api } from '../api'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { useFavorites } from '../favorites'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { useAsync } from '../util'
import { loginHref } from '../router'
import { useSession } from '../session'

export default function Favorites() {
  const { t } = useI18n()
  const ids = useFavorites()
  // Items that were deleted since are left out.
  const { data, error, loading, reload } = useAsync(
    () => Promise.all(ids.map(id => api.get<Item>(`/items/${id}`).catch(() => null))).then(list => list.filter((x): x is Item => !!x)),
    [ids.join(',')],
  )
  const { user } = useSession()
  if (!user) return (
    <>
      <header className="page-head"><h1>{t('fav.title')}</h1></header>
      <p><a href={loginHref('/favorites')}>{t('fav.signIn')}</a></p>
    </>
  )
  return (
    <>
      <header className="page-head"><h1>{t('fav.title')}</h1></header>
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('fav.empty')}</Empty>}
      {data && data.length > 0 && <div className="grid grid-items">{data.map(i => <ItemCard key={i.id} item={i} />)}</div>}
    </>
  )
}
