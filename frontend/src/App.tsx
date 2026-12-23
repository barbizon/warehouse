import { Layout } from './components/Layout'
import { Loading } from './components/Feedback'
import Account from './pages/Account'
import Admin from './pages/Admin'
import { Login, Register, StaffLogin } from './pages/Auth'
import Collection from './pages/Collection'
import Home from './pages/Home'
import ItemPage from './pages/ItemPage'
import News from './pages/News'
import Requests from './pages/Requests'
import WarehousePage from './pages/Warehouse'
import { useRoute, useScrollTop } from './router'
import { SessionProvider, useSession } from './session'

function Routes() {
  const { path } = useRoute()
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
  if (a === 'requests' && p.length === 1) return <Requests />
  if (a === 'login' && p.length === 1) return <Login />
  if (a === 'register' && p.length === 1) return <Register />
  if (a === 'staff' && p.length === 1) return <StaffLogin />
  if (a === 'account' && p.length === 1) return <Account />
  if (a === 'admin' && p.length === 1) return <Admin />

  return (
    <>
      <h1>Page not found</h1>
      <p><a href="#/">Back to the warehouses</a></p>
    </>
  )
}

export default function App() {
  return (
    <SessionProvider>
      <Layout>
        <Routes />
      </Layout>
    </SessionProvider>
  )
}
