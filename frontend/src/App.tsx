import Notifications from './pages/Notifications'
import { useEffect, useRef } from 'react'
import { Layout } from './components/Layout'
import { QuotaDialog } from './components/QuotaDialog'
import { Loading } from './components/Feedback'
import Account from './pages/Account'
import Admin from './pages/Admin'
import { Login, Register } from './pages/Auth'
import Home from './pages/Home'
import ItemPage from './pages/ItemPage'
import SalePage from './pages/SalePage'
import Requests from './pages/Requests'
import Search from './pages/Search'
import About from './pages/About'
import Favorites from './pages/Favorites'
import MyItems from './pages/MyItems'
import Terms from './pages/Terms'
import WarehousePage from './pages/Warehouse'
import { LanguageProvider, useI18n } from './i18n'
import { syncPushLang } from './push'
import { navigate, useRoute, useScrollTop } from './router'
import { SessionProvider, useSession } from './session'
import WarehouseSold from './pages/WarehouseSold'
import { setCurrentCollection, useCollections } from './collections'

function Routes() {
  const { path } = useRoute()
  const { t } = useI18n()
  const { ready } = useSession()
  useScrollTop(path)
  const p = path.split('/').filter(Boolean)
  const [a, b, c] = p
  const cols = useCollections()
  // Entering /c/<slug> switches to that subsite; the main home page leaves it. Other pages keep it.
  useEffect(() => {
    if (p.length === 0) setCurrentCollection('')
    else if (a === 'c' && b && p.length === 2) setCurrentCollection(b)
  }, [path])

  if (!ready) return <Loading />

  if (p.length === 0) return <Home />
  if (a === 'c' && b && p.length === 2) {
    if (!cols.loaded) return <Loading />
    const col = cols.list.find(x => x.slug === b && x.active)
    if (col) return <Home key={b} collection={col} />
  }
  if (a === 'w' && b && p.length === 2) return <WarehousePage key={b} slug={b} />
  if (a === 'w' && b && c === 'sold' && p.length === 3) return <WarehouseSold key={b} slug={b} />
  // Old addresses of screens that were merged into others.
  if (a === 'w' && b && (c === 'collection' || c === 'news') && p.length === 3) return <Redirect to={`/w/${b}`} />
  if (a === 'admin' && b === 'requests' && p.length === 2) return <Redirect to="/requests" />
  if (a === 'staff' && p.length === 1) return <Redirect to="/login" />
  if (a === 'item' && b && p.length === 2) return <ItemPage key={b} id={b} />
  if (a === 'sale' && b && p.length === 2) return <SalePage key={b} id={b} />
  if (a === 'requests' && p.length === 1) return <Requests />
  if (a === 'search' && p.length === 1) return <Search />
  if (a === 'about' && p.length === 1) return <About />
  if (a === 'terms' && p.length === 1) return <Terms />
  if (a === 'favorites' && p.length === 1) return <Favorites />
  if (a === 'my-items' && p.length === 1) return <MyItems />
  if (a === 'login' && p.length === 1) return <Login />
  if (a === 'register' && p.length === 1) return <Register />
  if (a === 'account' && p.length === 1) return <Account />
  if (a === 'notifications' && p.length === 1) return <Notifications />
  if (a === 'admin' && p.length === 1) return <Admin />

  return (
    <>
      <h1>{t('notFound.title')}</h1>
      <p><a href="#/">{t('notFound.back')}</a></p>
    </>
  )
}

// When a signed-in visitor switches language, tell the server so push notifications follow it.
function PushLangSync() {
  const { lang } = useI18n()
  const { user } = useSession()
  const previous = useRef(lang)
  const visitor = !!user
  useEffect(() => {
    if (previous.current === lang) return
    previous.current = lang
    if (visitor) void syncPushLang(lang)
  }, [lang, visitor])
  return null
}

export default function App() {
  return (
    <LanguageProvider>
      <SessionProvider>
        <PushLangSync />
        <Layout>
          <Routes />
        </Layout>
        <QuotaDialog />
      </SessionProvider>
    </LanguageProvider>
  )
}

function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to), [to])
  return null
}
