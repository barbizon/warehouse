import { useState } from 'react'
import { api } from '../api'
import { ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import type { Key } from '../i18n'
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

const TABS: { key: TabKey; label: Key }[] = [
  { key: 'overview', label: 'tab.overview' },
  { key: 'openings', label: 'tab.openings' },
  { key: 'inventory', label: 'tab.inventory' },
  { key: 'news', label: 'tab.news' },
  { key: 'requests', label: 'tab.requests' },
  { key: 'profile', label: 'tab.profile' },
]

export default function Admin() {
  const { user } = useSession()
  const { t, rich } = useI18n()
  if (!user) {
    return (
      <>
        <h1>{t('nav.admin')}</h1>
        <p>{rich('admin.staffRequired', [c => <a href={loginHref('/admin', true)}>{c}</a>])}</p>
      </>
    )
  }
  if (!isStaff(user)) {
    return (
      <>
        <h1>{t('nav.admin')}</h1>
        <p className="muted">{t('admin.staffOnly')}</p>
      </>
    )
  }
  return <Shell user={user} />
}

function Shell({ user }: { user: User }) {
  const { t, rich } = useI18n()
  const superadmin = user.role === 'superadmin'
  const list = useAsync(() => (superadmin ? api.get<Warehouse[]>('/platform/warehouses') : Promise.resolve([] as Warehouse[])), [superadmin])
  const [picked, setPicked] = useState('')
  const [tab, setTab] = useState<TabKey>('overview')

  if (list.loading && !list.data) return <Loading />
  if (list.error) return <ErrorBox message={list.error} onRetry={list.reload} />

  const warehouses = list.data ?? []
  const wid = superadmin ? (warehouses.find(w => w.id === picked) ?? warehouses[0])?.id ?? '' : user.warehouse_id ?? ''
  const tabs = superadmin ? [...TABS, { key: 'platform' as TabKey, label: 'tab.platform' as Key }] : TABS
  const active: TabKey = !wid ? 'platform' : tab

  return (
    <>
      <header className="page-head">
        <p className="eyebrow">{t(superadmin ? 'role.superadmin' : 'role.owner')} · {user.name} · <a href="#/account">{t('nav.account')}</a></p>
        <h1>{t('nav.admin')}</h1>
        {superadmin && warehouses.length > 0 && (
          <label className="field wh-select">
            <span className="field-label">{t('common.warehouse')}</span>
            <select value={wid} onChange={e => setPicked(e.target.value)}>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>{w.name}{w.active ? '' : ` ${t('common.inactive')}`}</option>
              ))}
            </select>
          </label>
        )}
        {!superadmin && user.warehouse_slug && <p className="muted">{rich('admin.warehouseLine', [c => <a href={`#/w/${user.warehouse_slug}`}><bdi dir="ltr">{c}</bdi></a>], { slug: user.warehouse_slug })}</p>}
      </header>

      <div className="tabs" role="tablist" aria-label={t('admin.sections')}>
        {tabs.filter(x => wid || x.key === 'platform').map(x => (
          <button key={x.key} type="button" role="tab" aria-selected={active === x.key} className={active === x.key ? 'tab is-active' : 'tab'} onClick={() => setTab(x.key)}>
            {t(x.label)}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {!wid && !superadmin && <p className="msg msg-error">{t('admin.notLinked')}</p>}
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
