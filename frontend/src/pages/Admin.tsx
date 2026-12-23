import { useState } from 'react'
import { api } from '../api'
import { ErrorBox, Loading } from '../components/Feedback'
import { loginHref } from '../router'
import { isStaff, useSession } from '../session'
import type { User, Warehouse } from '../types'
import { useAsync } from '../util'
import Inventory from './admin/Inventory'
import NewsTab from './admin/NewsTab'
import Openings from './admin/Openings'
import Overview from './admin/Overview'
import Platform from './admin/Platform'
import Profile from './admin/Profile'
import RequestsTab from './admin/RequestsTab'

type TabKey = 'overview' | 'openings' | 'inventory' | 'news' | 'requests' | 'profile' | 'platform'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'openings', label: 'Openings' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'news', label: 'News' },
  { key: 'requests', label: 'Requests' },
  { key: 'profile', label: 'Warehouse profile' },
]

export default function Admin() {
  const { user } = useSession()
  if (!user) {
    return (
      <>
        <h1>Admin</h1>
        <p><a href={loginHref('/admin', true)}>Staff sign in</a> required.</p>
      </>
    )
  }
  if (!isStaff(user)) {
    return (
      <>
        <h1>Admin</h1>
        <p className="muted">This area is for warehouse staff.</p>
      </>
    )
  }
  return <Shell user={user} />
}

function Shell({ user }: { user: User }) {
  const superadmin = user.role === 'superadmin'
  const list = useAsync(() => (superadmin ? api.get<Warehouse[]>('/platform/warehouses') : Promise.resolve([] as Warehouse[])), [superadmin])
  const [picked, setPicked] = useState('')
  const [tab, setTab] = useState<TabKey>('overview')

  if (list.loading && !list.data) return <Loading />
  if (list.error) return <ErrorBox message={list.error} onRetry={list.reload} />

  const warehouses = list.data ?? []
  const wid = superadmin ? (warehouses.find(w => w.id === picked) ?? warehouses[0])?.id ?? '' : user.warehouse_id ?? ''
  const tabs = superadmin ? [...TABS, { key: 'platform' as TabKey, label: 'Platform' }] : TABS
  const active: TabKey = !wid ? 'platform' : tab

  return (
    <>
      <header className="page-head">
        <p className="eyebrow">{superadmin ? 'Superadmin' : 'Owner'} · {user.name}</p>
        <h1>Admin</h1>
        {superadmin && warehouses.length > 0 && (
          <label className="field wh-select">
            <span className="field-label">Warehouse</span>
            <select value={wid} onChange={e => setPicked(e.target.value)}>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>{w.name}{w.active ? '' : ' (inactive)'}</option>
              ))}
            </select>
          </label>
        )}
        {!superadmin && user.warehouse_slug && <p className="muted">Warehouse: <a href={`#/w/${user.warehouse_slug}`}>{user.warehouse_slug}</a></p>}
      </header>

      <div className="tabs" role="tablist" aria-label="Admin sections">
        {tabs.filter(t => wid || t.key === 'platform').map(t => (
          <button key={t.key} type="button" role="tab" aria-selected={active === t.key} className={active === t.key ? 'tab is-active' : 'tab'} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {!wid && !superadmin && <p className="msg msg-error">Your account is not linked to a warehouse. Ask the platform admin.</p>}
        {wid && active === 'overview' && <Overview key={wid} wid={wid} onNavigate={t => setTab(t)} />}
        {wid && active === 'openings' && <Openings key={wid} wid={wid} />}
        {wid && active === 'inventory' && <Inventory key={wid} wid={wid} />}
        {wid && active === 'news' && <NewsTab key={wid} wid={wid} />}
        {wid && active === 'requests' && <RequestsTab key={wid} wid={wid} />}
        {wid && active === 'profile' && <Profile key={wid} wid={wid} onSaved={superadmin ? list.reload : undefined} />}
        {superadmin && active === 'platform' && <Platform warehouses={warehouses} onChanged={list.reload} />}
      </div>
    </>
  )
}
