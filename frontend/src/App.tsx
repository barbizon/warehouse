import { useEffect, useRef } from 'react'
import { Layout } from './components/Layout'
import { Loading } from './components/Feedback'
import Account from './pages/Account'
import Admin from './pages/Admin'
import { Login, Register } from './pages/Auth'
import Collection from './pages/Collection'
import Home from './pages/Home'
import ItemPage from './pages/ItemPage'
import SalePage from './pages/SalePage'
import News from './pages/News'
import Requests from './pages/Requests'
import Search from './pages/Search'
import About from './pages/About'
import StaffRequests from './pages/StaffRequests'
import Favorites from './pages/Favorites'
import Terms from './pages/Terms'
import WarehousePage from './pages/Warehouse'
import { LanguageProvider, useI18n } from './i18n'
import { syncPushLang } from './push'
import { useRoute, useScrollTop } from './router'
import { SessionProvider, useSession } from './session'

function Routes() {
  const { path } = useRoute()
  const { t } = useI18n()
  const { ready } = useSession()
  useScrollTop(path)

  if (!ready) return <Loading />

  const p = path.split('/').filter(Boolean)
  const [a, b, c] = p

  if (p.length === 0) return <Home />
  if (a === 'w' && b && p.length === 2) return <WarehousePage key={b} slug={b} />
  if (a === 'w' && b && c === 'collection' && p.length === 3) return <Collection key={b} slug={b} />
  if (a === 'w' && b && c === 'news' && p.length === 3) return <News key={b} slug={b} />
  if (a === 'item' && b && p.length === 2) return <ItemPage key={b} id={b} />
  if (a === 'sale' && b && p.length === 2) return <SalePage key={b} id={b} />
  if (a === 'requests' && p.length === 1) return <Requests />
  if (a === 'search' && p.length === 1) return <Search />
  if (a === 'about' && p.length === 1) return <About />
  if (a === 'terms' && p.length === 1) return <Terms />
  if (a === 'favorites' && p.length === 1) return <Favorites />
  if (a === 'login' && p.length === 1) return <Login />
  if (a === 'register' && p.length === 1) return <Register />
  if (a === 'staff' && p.length === 1) return <Login />
  if (a === 'account' && p.length === 1) return <Account />
  if (a === 'admin' && p.length === 1) return <Admin />
  if (a === 'admin' && b === 'requests' && p.length === 2) return <StaffRequests />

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
      </SessionProvider>
    </LanguageProvider>
  )
}
