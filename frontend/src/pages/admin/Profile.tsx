import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import type { Warehouse } from '../../types'
import { useAction, useAsync } from '../../util'

function ProfileForm({ w, wid, onSaved }: { w: Warehouse; wid: string; onSaved?: () => void }) {
  const [name, setName] = useState(w.name)
  const [tagline, setTagline] = useState(w.tagline)
  const [description, setDescription] = useState(w.description)
  const [address, setAddress] = useState(w.address)
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail('Name is required.')
    return act.run(async () => {
      await api.put<Warehouse>(`/admin/warehouses/${wid}`, { name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim() })
      onSaved?.()
      return 'Saved.'
    })
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <Field label="Name"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Tagline"><input value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
      <Field label="Address"><input value={address} onChange={e => setAddress(e.target.value)} /></Field>
      <Field label="Description"><textarea rows={6} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save profile'}</button>
      <Msg error={act.error} ok={act.ok} />
    </form>
  )
}

export default function Profile({ wid, onSaved }: { wid: string; onSaved?: () => void }) {
  const { data, error, loading, reload } = useAsync(() => api.get<Warehouse>(`/admin/warehouses/${wid}`), [wid])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || 'Not found.'} onRetry={reload} />
  return (
    <>
      <h2>Warehouse profile</h2>
      <ProfileForm w={data} wid={wid} onSaved={onSaved} />
    </>
  )
}
