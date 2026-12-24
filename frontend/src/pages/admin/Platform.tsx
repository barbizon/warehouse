import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { StaffAccount, Warehouse } from '../../types'
import { EMAIL_RE, fmtDate, useAction, useAsync } from '../../util'

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

function WarehousesSection({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => void }) {
  const { t, rich } = useI18n()
  const [slug, setSlug] = useState('')
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const create = useAction()
  const toggle = useAction()
  const [adding, setAdding] = useState(false)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const s = slug.trim()
    if (!s) return create.fail(t('platform.slugRequired'))
    if (!SLUG_RE.test(s)) return create.fail(t('platform.slugInvalid'))
    if (!name.trim()) return create.fail(t('platform.nameRequired'))
    return create.run(async () => {
      await api.post<Warehouse>('/platform/warehouses', { slug: s, name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim() })
      setSlug('')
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

  return (
    <section aria-label={t('platform.warehouses')}>
      {!adding && <button type="button" className="btn btn-sm platform-add" onClick={() => setAdding(true)}>{t('platform.newWarehouse')}</button>}
      {!adding && <Msg ok={create.ok} />}
      {adding && <form className="form panel" onSubmit={submit} noValidate>
        <Field label={t('platform.slug')} hint={rich('platform.slugHint', [c => <bdi dir="ltr">{c}</bdi>])}><input dir="ltr" autoCapitalize="none" value={slug} onChange={e => setSlug(e.target.value)} /></Field>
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
      <Msg error={toggle.error} />
      <div className="stack">
        {warehouses.map(w => (
          <article key={w.id} className="card row-card">
            <div className="grow">
              <h3>{w.name} {w.active ? <Badge tone="ok">{t('platform.active')}</Badge> : <Badge tone="muted">{t('platform.inactive')}</Badge>} {w.notify_requests && <Badge tone="warn">{t('platform.notifyOn')}</Badge>}</h3>
              <p className="muted small"><bdi dir="ltr">/{w.slug}</bdi>{w.address && <> · <bdi>{w.address}</bdi></>}</p>
              <label className="check small">
                <input type="checkbox" checked={w.notify_requests} onChange={() => setNotify(w)} disabled={toggle.busy} /> {t('platform.notify')}
              </label>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setActive(w)} disabled={toggle.busy}>{w.active ? t('platform.deactivate') : t('platform.activate')}</button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function StaffRow({ s, onChanged }: { s: StaffAccount; onChanged: () => void }) {
  const { t, rich } = useI18n()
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
    <article className="card row-card">
      <div className="grow">
        <h3>{s.name} <Badge tone={owner ? 'info' : 'muted'}>{t(`role.${s.role}`)}</Badge></h3>
        <p className="muted small"><bdi dir="ltr">{s.email}</bdi>{s.warehouse_name ? ` · ${s.warehouse_name}` : ''} · {t('platform.since', { date: fmtDate(s.created_at) })}</p>
        {owner && mode === '' && (
          <div className="row">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { act.reset(); setMode('password') }}>{t('platform.resetPassword')}</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { act.reset(); setMode('delete') }}>{t('common.delete')}</button>
          </div>
        )}
        {mode === 'password' && (
          <form className="form inline-form" onSubmit={reset} noValidate>
            <Field label={t('account.new')} hint={t('account.atLeast', { min: 10 })}><input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
            <div className="form-actions">
              <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('platform.setPassword')}</button>
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => { setMode(''); setPw('') }} disabled={act.busy}>{t('common.cancel')}</button>
            </div>
          </form>
        )}
        {mode === 'delete' && (
          <div className="row">
            <span className="small">{rich('platform.confirmDelete', [c => <bdi dir="ltr">{c}</bdi>], { username: s.email })}</span>
            <button type="button" className="btn btn-sm btn-danger" onClick={remove} disabled={act.busy}>{act.busy ? t('common.deleting') : t('common.yesDelete')}</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode('')} disabled={act.busy}>{t('common.keep')}</button>
          </div>
        )}
        <Msg error={act.error} ok={act.ok} />
      </div>
    </article>
  )
}

function StaffSection({ warehouses }: { warehouses: Warehouse[] }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<StaffAccount[]>('/platform/staff'), [])
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [wid, setWid] = useState('')
  const [role, setRole] = useState<'owner' | 'superadmin'>('owner')
  const create = useAction()
  const [adding, setAdding] = useState(false)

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
      {!adding && <button type="button" className="btn btn-sm platform-add" onClick={() => setAdding(true)}>{t('platform.newOwner')}</button>}
      {!adding && <Msg ok={create.ok} />}
      {adding && <form className="form panel" onSubmit={submit} noValidate>
        <Field label={t('common.email')}><input type="email" dir="ltr" autoCapitalize="none" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('common.password')} hint={t('account.atLeast', { min: 10 })}><input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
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
      <div className="stack">
        {data?.map(s => <StaffRow key={s.id} s={s} onChanged={reload} />)}
      </div>
    </section>
  )
}

export default function Platform({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => void }) {
  const { t } = useI18n()
  const [view, setView] = useState<'warehouses' | 'staff'>('warehouses')
  return (
    <>
      <div className="section-head tab-head">
        <div className="seg" role="group">
          {(['warehouses', 'staff'] as const).map(v => (
            <button key={v} type="button" className={view === v ? 'is-active' : ''} aria-pressed={view === v} onClick={() => setView(v)}>
              {t(v === 'warehouses' ? 'platform.warehouses' : 'platform.staff')}
            </button>
          ))}
        </div>
      </div>
      {view === 'warehouses' ? <WarehousesSection warehouses={warehouses} onChanged={onChanged} /> : <StaffSection warehouses={warehouses} />}
    </>
  )
}
