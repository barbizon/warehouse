import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { BellIcon, GaugeIcon, HomeIcon, KeyIcon, LockIcon, ShieldIcon, TrashIcon, UnlockIcon } from '../../components/Icons'
import { useI18n } from '../../i18n'
import type { Item, PlanRequest, StaffAccount, Trial, StoreApplication, VisitorAccount, Warehouse } from '../../types'
import { useSession } from '../../session'
import { StoreRequests } from './StoreRequests'
import { WarehouseLimitsEditor } from './LimitsEditor'
import { TrialLine } from './Trial'
import { PlanPicker, usePlans } from './PlansTab'
import { EMAIL_RE, fmtDate, useAction, useAsync } from '../../util'
import { PasswordInput } from '../../components/PasswordInput'
import { PromoteButton } from '../../components/Promote'

/** Chips for the warehouses of an owner, or the owners of a warehouse: × removes one, the picker adds one. */
function LinkChips({ label, items, options, addLabel, onAdd, onRemove, busy }: {
  label: string
  items: { id: string; name: string }[]
  options: { id: string; name: string }[]
  addLabel: string
  onAdd: (id: string) => void
  onRemove: (id: string) => void
  busy: boolean
}) {
  const { t } = useI18n()
  const rest = options.filter(o => !items.some(i => i.id === o.id))
  return (
    <div className="link-chips">
      <span className="link-label">{label}</span>
      {items.map(i => (
        <span key={i.id} className="link-chip">
          <bdi>{i.name}</bdi>
          <button type="button" onClick={() => onRemove(i.id)} disabled={busy} aria-label={t('links.remove', { name: i.name })} title={t('links.remove', { name: i.name })}>×</button>
        </span>
      ))}
      {rest.length > 0 && (
        <select className="link-add" value="" disabled={busy} onChange={e => e.target.value && onAdd(e.target.value)} aria-label={addLabel}>
          <option value="">{addLabel}</option>
          {rest.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
    </div>
  )
}

function useLinks(onChanged: () => void) {
  const act = useAction()
  return {
    act,
    add: (staffId: string, wid: string) => act.run(async () => { await api.post(`/platform/staff/${staffId}/warehouses`, { warehouse_id: wid }); onChanged() }),
    remove: (staffId: string, wid: string) => act.run(async () => { await api.del(`/platform/staff/${staffId}/warehouses/${wid}`); onChanged() }),
  }
}


function WarehousesSection({ warehouses, onChanged, adding, setAdding }: { warehouses: Warehouse[]; onChanged: () => void; adding: boolean; setAdding: (v: boolean) => void }) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const create = useAction()
  const toggle = useAction()
  const plans = usePlans()
  const trials = useAsync(() => api.get<Trial[]>('/platform/trials'), [])
  const staff = useAsync(() => api.get<StaffAccount[]>('/platform/staff'), [])
  const owners = (staff.data ?? []).filter(a => a.role === 'owner')
  const links = useLinks(staff.reload)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return create.fail(t('platform.nameRequired'))
    return create.run(async () => {
      await api.post<Warehouse>('/platform/warehouses', { name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim() })
      setName('')
      setTagline('')
      setDescription('')
      setAddress('')
      setAdding(false)
      onChanged()
      return t('platform.created')
    })
  }
  const setNotify = (w: Warehouse) =>
    toggle.run(async () => {
      await api.patch<Warehouse>(`/platform/warehouses/${w.id}/notify`, { notify_requests: !w.notify_requests })
      onChanged()
    })
  const setActive = (w: Warehouse) =>
    toggle.run(async () => {
      await api.patch<Warehouse>(`/platform/warehouses/${w.id}/active`, { active: !w.active })
      onChanged()
    })
  const setTasks = (w: Warehouse) =>
    toggle.run(async () => {
      await api.patch<Warehouse>(`/platform/warehouses/${w.id}/tasks`, { allow_tasks: !w.allow_tasks })
      onChanged()
    })
  const setTrusted = (w: Warehouse) =>
    toggle.run(async () => {
      await api.patch<Warehouse>(`/platform/warehouses/${w.id}/trusted`, { trusted: !w.trusted })
      onChanged()
    })
  const [limitsFor, setLimitsFor] = useState('')

  return (
    <section aria-label={t('platform.warehouses')}>
      {!adding && <Msg ok={create.ok} />}
      {adding && <form className="form panel cols lead" onSubmit={submit} noValidate>
        <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('common.tagline')}><input value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
        <Field label={t('common.address')}><input value={address} onChange={e => setAddress(e.target.value)} /></Field>
        <Field label={t('common.description')}><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <Msg error={create.error} />
        <div className="row">
          <button className="btn" type="submit" disabled={create.busy}>{create.busy ? t('common.creating') : t('platform.createWarehouse')}</button>
          <button className="btn btn-ghost" type="button" onClick={() => { setAdding(false); create.reset() }}>{t('common.cancel')}</button>
        </div>
      </form>}
      {warehouses.length === 0 && <Empty>{t('platform.noWarehouses')}</Empty>}
      <Msg error={toggle.error || links.act.error} />
      <ul className="inv-list">
        {warehouses.map(w => (
          <li key={w.id} className="inv-row inv-wrap">
            <span className="inv-thumb inv-ic" aria-hidden="true"><HomeIcon /></span>
            <div className="inv-main">
              <strong>{w.name}</strong>
              {w.address && <span className="muted small"><bdi>{w.address}</bdi></span>}
            </div>
            <div className="inv-actions">
              <PlanPicker wid={w.id} name={w.name} defs={plans.defs} plans={plans.plans} onMoved={() => { plans.reload(); trials.reload(); if (limitsFor === w.id) { setLimitsFor(''); setTimeout(() => setLimitsFor(w.id)) } }} />
              <button type="button" className={`inv-status ${w.active ? 'is-ok' : 'is-sold'}`} onClick={() => setActive(w)} disabled={toggle.busy}
                title={w.active ? t('platform.deactivate') : t('platform.activate')}>
                {w.active ? t('platform.active') : t('platform.inactive')}
              </button>
              <button type="button" className={w.notify_requests ? 'icon-btn is-on is-bell' : 'icon-btn'} aria-pressed={w.notify_requests} onClick={() => setNotify(w)} disabled={toggle.busy}
                aria-label={`${t('platform.notify')}: ${w.name}`} title={t('platform.notify')}><BellIcon /></button>
              <button type="button" className={w.trusted ? 'icon-btn is-on is-trust' : 'icon-btn'} aria-pressed={w.trusted} onClick={() => setTrusted(w)} disabled={toggle.busy}
                aria-label={`${t('trust.label')}: ${w.name}`} title={t('trust.label')}><ShieldIcon /></button>
              <button type="button" className={w.allow_tasks ? 'icon-btn is-on' : 'icon-btn'} aria-pressed={!!w.allow_tasks} onClick={() => setTasks(w)} disabled={toggle.busy}
                aria-label={`${t('tasks.open')}: ${w.name}`} title={t('tasks.open')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 7 2 2 3-3M4 17l2 2 3-3M12 8h8M12 18h8" /></svg>
              </button>
              {w.active && <PromoteButton kind="warehouse" id={w.id} name={w.name} />}
              <button type="button" className={limitsFor === w.id ? 'icon-btn is-on' : 'icon-btn'} aria-expanded={limitsFor === w.id} onClick={() => setLimitsFor(limitsFor === w.id ? '' : w.id)}
                aria-label={`${t('limits.title')}: ${w.name}`} title={t('limits.title')}><GaugeIcon /></button>
            </div>
            <div className="inv-more">
              <LinkChips label={t('links.owners')} items={owners.filter(o => o.warehouses.some(x => x.id === w.id))} options={owners.filter(o => o.warehouses.length < o.max_warehouses)} addLabel={t('links.addOwner')} busy={links.act.busy}
                onAdd={id => links.add(id, w.id)} onRemove={id => links.remove(id, w.id)} />
            </div>
            {trials.data?.filter(x => x.warehouse_id === w.id).map(x => <TrialLine key={`${x.ends}:${x.unblocked}`} trial={x} onSaved={trials.reload} />)}
            {limitsFor === w.id && <div className="inv-more"><WarehouseLimitsEditor wid={w.id} onDone={() => { setLimitsFor(''); plans.reload(); trials.reload() }} /></div>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Lock / unlock button: a locked account cannot sign in and is signed out at once. */
function LockButton({ path, locked, name, onChanged }: { path: string; locked: boolean; name: string; onChanged: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const label = t(locked ? 'people.unlock' : 'people.lock')
  return (
    <button type="button" className={locked ? 'icon-btn is-locked' : 'icon-btn'} disabled={act.busy} aria-pressed={locked} aria-label={`${label}: ${name}`} title={label}
      onClick={() => act.run(async () => { await api.patch(`${path}/locked`, { locked: !locked }); onChanged() })}>
      {locked ? <LockIcon /> : <UnlockIcon />}
    </button>
  )
}

function StaffRow({ s, warehouses, onChanged }: { s: StaffAccount; warehouses: Warehouse[]; onChanged: () => void }) {
  const { t } = useI18n()
  const { user } = useSession()
  const links = useLinks(onChanged)
  const [mode, setMode] = useState<'' | 'password' | 'delete'>('')
  const [pw, setPw] = useState('')
  const act = useAction()
  const owner = s.role === 'owner'

  const reset = (e: FormEvent) => {
    e.preventDefault()
    if (pw.length < 10) return act.fail(t('platform.passwordShort', { min: 10 }))
    return act.run(async () => {
      await api.put(`/platform/staff/${s.id}/password`, { password: pw })
      setPw('')
      setMode('')
      return t('platform.passwordReset')
    })
  }
  const remove = () =>
    act.run(async () => {
      await api.del(`/platform/staff/${s.id}`)
      onChanged()
    })

  return (
    <li className={s.locked ? 'inv-row inv-wrap is-locked' : 'inv-row inv-wrap'}>
      <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{s.name.trim().charAt(0).toUpperCase()}</span>
      <div className="inv-main">
        <strong>{s.name}{s.locked && <span className="locked-tag">{t('people.locked')}</span>}</strong>
        <span className="muted small"><bdi dir="ltr">{s.email}</bdi>
          {owner && <> · <span className={s.warehouses.length > s.max_warehouses ? 'wh-count is-over' : 'wh-count'} title={s.warehouses.length >= s.max_warehouses ? t('links.atLimit') : undefined}>{t('links.whCount', { n: s.warehouses.length, max: s.max_warehouses })}</span></>}
        </span>
      </div>
      {mode === 'delete' ? (
        <div className="inv-confirm">
          <button type="button" className="btn btn-sm btn-danger" onClick={remove} disabled={act.busy}>{act.busy ? t('common.deleting') : t('common.yesDelete')}</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode('')} disabled={act.busy}>{t('common.keep')}</button>
        </div>
      ) : (
        <div className="inv-actions">
          <span className={`inv-status ${owner ? 'is-ok' : 'is-sold'}`}>{t(`role.${s.role}`)}</span>
          {s.id !== user?.id && <LockButton path={`/platform/staff/${s.id}`} locked={s.locked} name={s.name} onChanged={onChanged} />}
          {owner && <>
            <button type="button" className={mode === 'password' ? 'icon-btn is-on' : 'icon-btn'} onClick={() => { act.reset(); setMode(mode === 'password' ? '' : 'password') }}
              aria-label={`${t('platform.resetPassword')}: ${s.name}`} title={t('platform.resetPassword')}><KeyIcon /></button>
            <button type="button" className="icon-btn" onClick={() => { act.reset(); setMode('delete') }} aria-label={`${t('common.delete')}: ${s.name}`} title={t('common.delete')}><TrashIcon /></button>
          </>}
        </div>
      )}
      {mode === 'password' && (
        <form className="form inline-form inv-more" onSubmit={reset} noValidate>
          <Field label={t('account.new')} hint={t('account.atLeast', { min: 10 })}><PasswordInput autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
          <div className="form-actions">
            <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('platform.setPassword')}</button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={() => { setMode(''); setPw('') }} disabled={act.busy}>{t('common.cancel')}</button>
          </div>
        </form>
      )}
      {owner && (
        <div className="inv-more">
          <LinkChips label={t('links.manages')} items={s.warehouses} options={s.warehouses.length < s.max_warehouses ? warehouses : []} addLabel={t('links.addWarehouse')} busy={links.act.busy}
            onAdd={id => links.add(s.id, id)} onRemove={id => links.remove(s.id, id)} />
        </div>
      )}
      {(act.error || act.ok || links.act.error) && <div className="inv-more"><Msg error={act.error || links.act.error} ok={act.ok} /></div>}
    </li>
  )
}

function StaffSection({ warehouses, adding, setAdding }: { warehouses: Warehouse[]; adding: boolean; setAdding: (v: boolean) => void }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<StaffAccount[]>('/platform/staff'), [])
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [wid, setWid] = useState('')
  const [role, setRole] = useState<'owner' | 'superadmin'>('owner')
  const create = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const wh = wid || warehouses[0]?.id
    if (!EMAIL_RE.test(email.trim())) return create.fail(t('login.invalidEmail'))
    if (!name.trim()) return create.fail(t('platform.nameRequired'))
    if (password.length < 10) return create.fail(t('platform.passwordShort', { min: 10 }))
    if (role === 'owner' && !wh) return create.fail(t('platform.createWarehouseFirst'))
    return create.run(async () => {
      await api.post<StaffAccount>('/platform/staff', { email: email.trim(), name: name.trim(), password, role, warehouse_id: role === 'owner' ? wh : undefined })
      setEmail('')
      setName('')
      setPassword('')
      setAdding(false)
      reload()
      return t('platform.ownerCreated')
    })
  }

  return (
    <section aria-label={t('platform.staff')}>
      {!adding && <Msg ok={create.ok} />}
      {adding && <form className="form panel cols lead" onSubmit={submit} noValidate>
        <Field label={t('common.email')}><input type="email" dir="ltr" autoCapitalize="none" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('common.password')} hint={t('account.atLeast', { min: 10 })}><PasswordInput autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <Field label={t('common.role')}>
          <select value={role} onChange={e => setRole(e.target.value as 'owner' | 'superadmin')}>
            <option value="owner">{t('role.owner')}</option>
            <option value="superadmin">{t('role.superadmin')}</option>
          </select>
        </Field>
        {role === 'owner' && (
          <Field label={t('common.warehouse')}>
            <select value={wid || warehouses[0]?.id || ''} onChange={e => setWid(e.target.value)}>
              {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
        )}
        <Msg error={create.error} />
        <div className="row">
          <button className="btn" type="submit" disabled={create.busy}>{create.busy ? t('common.creating') : t('platform.createOwner')}</button>
          <button className="btn btn-ghost" type="button" onClick={() => { setAdding(false); create.reset() }}>{t('common.cancel')}</button>
        </div>
      </form>}
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('platform.noStaff')}</Empty>}
      <ul className="inv-list">
        {data?.map(s => <StaffRow key={s.id} s={s} warehouses={warehouses} onChanged={reload} />)}
      </ul>
    </section>
  )
}

/** Admin tab: every warehouse (owners, plan, limits, switches) and the requests to open one. */
export function WarehousesTab({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [view, setView] = useState<'warehouses' | 'requests'>('warehouses')
  const [adding, setAdding] = useState(false)
  const pending = useAsync(() => api.get<StoreApplication[]>('/platform/store-applications'), [view])
  const planPending = useAsync(() => api.get<PlanRequest[]>('/platform/plan-requests'), [view])
  const itemPending = useAsync(() => api.get<Item[]>('/platform/pending-items'), [view])
  const count = (pending.data?.length ?? 0) + (planPending.data?.length ?? 0) + (itemPending.data?.length ?? 0)
  return (
    <>
      <div className="section-head tab-head tab-head-split">
        <div className="seg" role="group">
          {(['warehouses', 'requests'] as const).map(v => (
            <button key={v} type="button" className={view === v ? 'is-active' : ''} aria-pressed={view === v} onClick={() => { setView(v); setAdding(false) }}>
              {t(v === 'warehouses' ? 'platform.warehouses' : 'storeReq.tab')}
              {v === 'requests' && count > 0 && <span className="seg-count">{count}</span>}
            </button>
          ))}
        </div>
        {view === 'warehouses' && !adding && <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>{t('platform.newWarehouse')}</button>}
      </div>
      {view === 'warehouses' && <WarehousesSection warehouses={warehouses} onChanged={onChanged} adding={adding} setAdding={setAdding} />}
      {view === 'requests' && <StoreRequests onChanged={() => { onChanged(); pending.reload(); planPending.reload(); itemPending.reload() }} />}
    </>
  )
}

function VisitorsSection() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<VisitorAccount[]>('/platform/visitors'), [])
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const list = data?.filter(v => !needle || v.name.toLowerCase().includes(needle) || v.email.includes(needle))
  return (
    <section aria-label={t('people.users')}>
      {data && data.length > 8 && <input className="people-search" type="search" placeholder={t('people.search')} value={q} onChange={e => setQ(e.target.value)} />}
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {list && list.length === 0 && <Empty>{t('people.noUsers')}</Empty>}
      <ul className="inv-list">
        {list?.map(v => (
          <li key={v.id} className={v.locked ? 'inv-row is-locked' : 'inv-row'}>
            <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{v.name.trim().charAt(0).toUpperCase()}</span>
            <div className="inv-main">
              <strong>{v.name}{v.locked && <span className="locked-tag">{t('people.locked')}</span>}</strong>
              <span className="muted small"><bdi dir="ltr">{v.email}</bdi> · {t('people.joined', { date: fmtDate(v.created_at) })}</span>
            </div>
            <div className="inv-actions">
              <LockButton path={`/platform/visitors/${v.id}`} locked={v.locked} name={v.name} onChanged={reload} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Admin tab: everyone with an account: staff (owners and main admins) and registered users. */
export default function Platform({ warehouses }: { warehouses: Warehouse[] }) {
  const { t } = useI18n()
  const [adding, setAdding] = useState(false)
  const [view, setView] = useState<'staff' | 'users'>('staff')
  return (
    <>
      <div className="section-head tab-head tab-head-split">
        <div className="seg" role="group">
          {(['staff', 'users'] as const).map(v => (
            <button key={v} type="button" className={view === v ? 'is-active' : ''} aria-pressed={view === v} onClick={() => { setView(v); setAdding(false) }}>
              {t(v === 'staff' ? 'people.staff' : 'people.users')}
            </button>
          ))}
        </div>
        {view === 'staff' && !adding && <button type="button" className="btn btn-sm" onClick={() => setAdding(true)}>{t('platform.newOwner')}</button>}
      </div>
      {view === 'staff' ? <StaffSection warehouses={warehouses} adding={adding} setAdding={setAdding} /> : <VisitorsSection />}
    </>
  )
}
