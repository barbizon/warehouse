import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import type { StaffAccount, Warehouse } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

function WarehousesSection({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => void }) {
  const [slug, setSlug] = useState('')
  const [name, setName] = useState('')
  const [tagline, setTagline] = useState('')
  const [description, setDescription] = useState('')
  const [address, setAddress] = useState('')
  const create = useAction()
  const toggle = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const s = slug.trim()
    if (!s) return create.fail('Slug is required.')
    if (!SLUG_RE.test(s)) return create.fail('Slug may only contain lowercase letters, digits and single hyphens.')
    if (!name.trim()) return create.fail('Name is required.')
    return create.run(async () => {
      await api.post<Warehouse>('/platform/warehouses', { slug: s, name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim() })
      setSlug('')
      setName('')
      setTagline('')
      setDescription('')
      setAddress('')
      onChanged()
      return 'Warehouse created.'
    })
  }
  const setActive = (w: Warehouse) =>
    toggle.run(async () => {
      await api.patch<Warehouse>(`/platform/warehouses/${w.id}/active`, { active: !w.active })
      onChanged()
    })

  return (
    <section aria-labelledby="pw-h">
      <h2 id="pw-h">Warehouses</h2>
      {warehouses.length === 0 && <Empty>No warehouses yet — create the first one below.</Empty>}
      <Msg error={toggle.error} />
      <div className="stack">
        {warehouses.map(w => (
          <article key={w.id} className="card row-card">
            <div className="grow">
              <h3>{w.name} {w.active ? <Badge tone="ok">Active</Badge> : <Badge tone="muted">Inactive</Badge>}</h3>
              <p className="muted small">/{w.slug}{w.address ? ` · ${w.address}` : ''}</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setActive(w)} disabled={toggle.busy}>{w.active ? 'Deactivate' : 'Activate'}</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      <form className="form panel" onSubmit={submit} noValidate>
        <h3>New warehouse</h3>
        <Field label="Slug" hint="Used in the address: #/w/your-slug"><input autoCapitalize="none" value={slug} onChange={e => setSlug(e.target.value)} /></Field>
        <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Tagline"><input value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
        <Field label="Address"><input value={address} onChange={e => setAddress(e.target.value)} /></Field>
        <Field label="Description"><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={create.busy}>{create.busy ? 'Creating…' : 'Create warehouse'}</button>
        <Msg error={create.error} ok={create.ok} />
      </form>
    </section>
  )
}

function StaffRow({ s, onChanged }: { s: StaffAccount; onChanged: () => void }) {
  const [mode, setMode] = useState<'' | 'password' | 'delete'>('')
  const [pw, setPw] = useState('')
  const act = useAction()
  const owner = s.role === 'owner'

  const reset = (e: FormEvent) => {
    e.preventDefault()
    if (pw.length < 10) return act.fail('Password must be at least 10 characters.')
    return act.run(async () => {
      await api.put(`/platform/staff/${s.id}/password`, { password: pw })
      setPw('')
      setMode('')
      return 'Password reset.'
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
        <h3>{s.name} <Badge tone={owner ? 'info' : 'muted'}>{s.role}</Badge></h3>
        <p className="muted small">{s.username}{s.warehouse_name ? ` · ${s.warehouse_name}` : ''} · since {fmtDate(s.created_at)}</p>
        {owner && mode === '' && (
          <div className="row">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { act.reset(); setMode('password') }}>Reset password</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { act.reset(); setMode('delete') }}>Delete</button>
          </div>
        )}
        {mode === 'password' && (
          <form className="form inline-form" onSubmit={reset} noValidate>
            <Field label="New password" hint="At least 10 characters"><input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
            <div className="form-actions">
              <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Set password'}</button>
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => { setMode(''); setPw('') }} disabled={act.busy}>Cancel</button>
            </div>
          </form>
        )}
        {mode === 'delete' && (
          <div className="row">
            <span className="small">Delete {s.username}?</span>
            <button type="button" className="btn btn-sm btn-danger" onClick={remove} disabled={act.busy}>{act.busy ? 'Deleting…' : 'Yes, delete'}</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode('')} disabled={act.busy}>Keep</button>
          </div>
        )}
        <Msg error={act.error} ok={act.ok} />
      </div>
    </article>
  )
}

function StaffSection({ warehouses }: { warehouses: Warehouse[] }) {
  const { data, error, loading, reload } = useAsync(() => api.get<StaffAccount[]>('/platform/staff'), [])
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [wid, setWid] = useState('')
  const create = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const wh = wid || warehouses[0]?.id
    if (!username.trim()) return create.fail('Username is required.')
    if (!name.trim()) return create.fail('Name is required.')
    if (password.length < 10) return create.fail('Password must be at least 10 characters.')
    if (!wh) return create.fail('Create a warehouse first.')
    return create.run(async () => {
      await api.post<StaffAccount>('/platform/staff', { username: username.trim(), name: name.trim(), password, warehouse_id: wh })
      setUsername('')
      setName('')
      setPassword('')
      reload()
      return 'Owner account created.'
    })
  }

  return (
    <section aria-labelledby="ps-h">
      <h2 id="ps-h">Staff accounts</h2>
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>No staff accounts.</Empty>}
      <div className="stack">
        {data?.map(s => <StaffRow key={s.id} s={s} onChanged={reload} />)}
      </div>
      <form className="form panel" onSubmit={submit} noValidate>
        <h3>New owner account</h3>
        <Field label="Username"><input autoCapitalize="none" autoComplete="off" value={username} onChange={e => setUsername(e.target.value)} /></Field>
        <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Password" hint="At least 10 characters"><input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <Field label="Warehouse">
          <select value={wid || warehouses[0]?.id || ''} onChange={e => setWid(e.target.value)}>
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </Field>
        <button className="btn" type="submit" disabled={create.busy}>{create.busy ? 'Creating…' : 'Create owner'}</button>
        <Msg error={create.error} ok={create.ok} />
      </form>
    </section>
  )
}

export default function Platform({ warehouses, onChanged }: { warehouses: Warehouse[]; onChanged: () => void }) {
  return (
    <>
      <WarehousesSection warehouses={warehouses} onChanged={onChanged} />
      <StaffSection warehouses={warehouses} />
    </>
  )
}
