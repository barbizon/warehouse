import NotificationsTab from './admin/NotificationsTab'
import { WarehousePicker } from '../components/WarehousePicker'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import type { Key } from '../i18n'
import { loginHref, navigate, useRoute } from '../router'
import { isStaff, useSession } from '../session'
import type { User, Warehouse } from '../types'
import { useAsync } from '../util'
import HoursTab from './admin/HoursTab'
import Inventory from './admin/Inventory'
import Openings from './admin/Openings'
import Overview from './admin/Overview'
import Platform, { WarehousesTab } from './admin/Platform'
import PlansTab from './admin/PlansTab'
import PromotionsTab from './admin/PromotionsTab'
import CollectionsTab from './admin/CollectionsTab'
import DashboardTab from './admin/DashboardTab'
import BackupTab from './admin/BackupTab'
import TasksTab from './admin/TasksTab'
import Profile from './admin/Profile'

type TabKey = 'overview' | 'openings' | 'inventory' | 'hours' | 'profile' | 'warehouses' | 'platform' | 'plans' | 'notifications' | 'promotions' | 'collections' | 'dashboard' | 'backup' | 'tasks'

const sv = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
const TAB_ICON: Record<TabKey, JSX.Element> = {
  overview: <svg {...sv}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>,
  openings: <svg {...sv}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>,
  inventory: <svg {...sv}><path d="M20 12 12 20 4 12V4h8z" /><circle cx="8.5" cy="8.5" r="1.5" /></svg>,
  hours: <svg {...sv}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  profile: <svg {...sv}><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>,
  warehouses: <svg {...sv}><path d="M2 20h20M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" /><path d="M8 11h.01M16 11h.01" /></svg>,
  notifications: <svg {...sv}><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 21h4" /></svg>,
  dashboard: <svg {...sv}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>,
  collections: <svg {...sv}><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><circle cx="17.25" cy="17.25" r="3.75" /></svg>,
  promotions: <svg {...sv}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>,
  tasks: <svg {...sv}><path d="m4 7 2 2 3-3M4 17l2 2 3-3M12 8h8M12 18h8" /></svg>,
  backup: <svg {...sv}><path d="M12 4v10M8 10l4 4 4-4M5 19h14" /></svg>,
  plans: <svg {...sv}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M7 15h4" /></svg>,
  platform: <svg {...sv}><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17.5" cy="9" r="2.5" /><path d="M16 14.3A5 5 0 0 1 21 19" /></svg>,
}

const TAB_KEYS: TabKey[] = ['overview', 'openings', 'inventory', 'hours', 'profile', 'warehouses', 'platform', 'plans', 'notifications', 'promotions', 'collections', 'dashboard', 'backup', 'tasks']

const TABS: { key: TabKey; label: Key }[] = [
  { key: 'overview', label: 'tab.overview' },
  { key: 'openings', label: 'tab.openings' },
  { key: 'inventory', label: 'tab.inventory' },
  { key: 'hours', label: 'tab.hours' },
  { key: 'profile', label: 'tab.profile' },
  { key: 'tasks', label: 'tab.tasks' },
]

export default function Admin() {
  const { user } = useSession()
  const { t, rich } = useI18n()
  if (!user) {
    return (
      <>
        <h1>{t('nav.admin')}</h1>
        <p>{rich('admin.staffRequired', [c => <a href={loginHref('/admin')}>{c}</a>])}</p>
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
  const { updateUser } = useSession()
  const superadmin = user.role === 'superadmin'
  const owned = user.warehouses ?? []
  const [switchErr, setSwitchErr] = useState('')
  // Owners: pick up warehouses added since sign-in.
  useEffect(() => {
    if (user.role === 'owner') api.get<User>('/auth/me').then(updateUser, () => {})
  }, [user.role, updateUser])
  const switchTo = (id: string) => {
    setSwitchErr('')
    api.put<User>('/me/warehouse', { warehouse_id: id }).then(updateUser, (e: Error) => setSwitchErr(e.message))
  }
  const list = useAsync(() => (superadmin ? api.get<Warehouse[]>('/platform/warehouses') : Promise.resolve([] as Warehouse[])), [superadmin])
  // The open tab and the main admin's chosen warehouse live in the address (#/admin?tab=…&w=…), so a refresh keeps them.
  const { query } = useRoute()
  const [picked, setPickedState] = useState(query.get('w') ?? '')
  const [tab, setTabState] = useState<TabKey>(() => (TAB_KEYS.includes(query.get('tab') as TabKey) ? (query.get('tab') as TabKey) : 'overview'))
  const remember = (k: TabKey, w: string) => {
    const q = new URLSearchParams({ tab: k })
    if (w) q.set('w', w)
    history.replaceState(null, '', `#/admin?${q}`)
  }
  const setTab = (k: TabKey) => { setTabState(k); remember(k, picked) }
  const setPicked = (w: string) => { setPickedState(w); remember(tab, w) }

  // Tasks: always for the main admin, for an owner only where it was opened.
  const ownerWid = superadmin ? '' : user.warehouse_id ?? ''
  const own = useAsync(() => (ownerWid ? api.get<Warehouse>(`/admin/warehouses/${ownerWid}`) : Promise.resolve(null)), [ownerWid])

  if (list.loading && !list.data) return <Loading />
  if (list.error) return <ErrorBox message={list.error} onRetry={list.reload} />

  const warehouses = list.data ?? []
  const wid = superadmin ? (warehouses.find(w => w.id === picked) ?? warehouses[0])?.id ?? '' : user.warehouse_id ?? ''
  const hasTasks = superadmin || (own.data?.id === wid && !!own.data.allow_tasks)
  const base = TABS.filter(x => x.key !== 'tasks' || hasTasks)
  const tabs = superadmin ? [...base, { key: 'dashboard' as TabKey, label: 'tab.dashboard' as Key }, { key: 'warehouses' as TabKey, label: 'platform.warehouses' as Key }, { key: 'platform' as TabKey, label: 'platform.staff' as Key }, { key: 'plans' as TabKey, label: 'tab.plans' as Key }, { key: 'promotions' as TabKey, label: 'tab.promotions' as Key }, { key: 'collections' as TabKey, label: 'tab.collections' as Key }, { key: 'notifications' as TabKey, label: 'tab.notifications' as Key }, { key: 'backup' as TabKey, label: 'tab.backup' as Key }] : base
  // A disabled warehouse: its owner sees only the overview, with a notice.
  const disabled = !superadmin && user.warehouse_active === false
  const sysTab = (k: TabKey) => k === 'platform' || k === 'plans' || k === 'warehouses' || k === 'notifications' || k === 'promotions' || k === 'collections' || k === 'dashboard' || k === 'backup'
  const active: TabKey = !wid && !sysTab(tab) ? 'platform' : disabled || (tab === 'tasks' && !hasTasks) ? 'overview' : tab

  return (
    <>
      <header className="page-head">
        <div className="title-row">
          <h1>{t('nav.admin')}</h1>
          <p className="tab-desc">{t(`tabDesc.${active}`)}</p>
        </div>
        {superadmin && wid && (
          <div className="seg admin-seg" role="group">
            <button type="button" aria-pressed={!sysTab(active)} className={!sysTab(active) ? 'is-active' : ''} onClick={() => setTab('overview')}>{t('admin.groupWarehouse')}</button>
            <button type="button" aria-pressed={sysTab(active)} className={sysTab(active) ? 'is-active' : ''} onClick={() => setTab('dashboard')}>{t('admin.groupSite')}</button>
          </div>
        )}
        {superadmin && warehouses.length > 0 && !sysTab(active) && (
          <WarehousePicker list={warehouses} value={wid} onChange={setPicked} />
        )}
        {!superadmin && owned.length > 0 && !(owned.length > 1 && active === 'profile') && (
          <WarehousePicker list={owned} value={wid} onChange={switchTo} />
        )}
      </header>
      {switchErr && <p className="msg msg-error">{switchErr}</p>}

      <div className="tiles" role="tablist" aria-label={t('admin.sections')}>
        {tabs.filter(x => (wid || sysTab(x.key)) && (!superadmin || !wid || sysTab(x.key) === sysTab(active))).map(x => (
          <button key={x.key} type="button" role="tab" aria-selected={active === x.key} className={active === x.key ? 'tile is-active' : 'tile'} disabled={disabled && x.key !== 'overview'} onClick={() => setTab(x.key)}>
            {TAB_ICON[x.key]}
            <span>{t(x.label)}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {disabled && <p className="msg msg-error">{t('admin.disabled')}</p>}
        {!wid && !superadmin && <p className="msg msg-error">{t('admin.notLinked')}</p>}
        {wid && active === 'overview' && <Overview key={wid} wid={wid} onNavigate={t => (t === 'requests' ? navigate('/requests') : setTab(t))} />}
        {wid && active === 'openings' && <Openings key={wid} wid={wid} />}
        {wid && active === 'inventory' && <Inventory key={wid} wid={wid} />}
        {wid && active === 'hours' && <HoursTab key={wid} wid={wid} />}
        {wid && active === 'tasks' && <TasksTab key={wid} wid={wid} />}
        {wid && active === 'profile' && <Profile key={wid} wid={wid} onSaved={superadmin ? list.reload : undefined} />}
        {superadmin && active === 'warehouses' && <WarehousesTab warehouses={warehouses} onChanged={list.reload} />}
        {superadmin && active === 'platform' && <Platform warehouses={warehouses} />}
        {superadmin && active === 'plans' && <PlansTab />}
        {superadmin && active === 'notifications' && <NotificationsTab />}
        {superadmin && active === 'promotions' && <PromotionsTab />}
        {superadmin && active === 'collections' && <CollectionsTab />}
        {superadmin && active === 'dashboard' && <DashboardTab />}
        {superadmin && active === 'backup' && <BackupTab />}
      </div>
    </>
  )
}
