import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Warehouse } from '../../types'
import { ImageField } from '../../components/ImageFields'
import { useAction, useAsync } from '../../util'

function ProfileForm({ w, wid, onSaved }: { w: Warehouse; wid: string; onSaved?: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(w.name)
  const [tagline, setTagline] = useState(w.tagline)
  const [description, setDescription] = useState(w.description)
  const [address, setAddress] = useState(w.address)
  const [logo, setLogo] = useState(w.logo_url)
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('platform.nameRequired'))
    return act.run(async () => {
      await api.put<Warehouse>(`/admin/warehouses/${wid}`, { name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim(), logo_url: logo })
      onSaved?.()
      return t('profile.saved')
    })
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <ImageField label={t('profile.logo')} value={logo} onChange={setLogo} />
      <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label={t('common.tagline')}><input value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
      <Field label={t('common.address')}><input value={address} onChange={e => setAddress(e.target.value)} /></Field>
      <Field label={t('common.description')}><textarea rows={6} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('profile.save')}</button>
      <Msg error={act.error} ok={act.ok} />
    </form>
  )
}

export default function Profile({ wid, onSaved }: { wid: string; onSaved?: () => void }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Warehouse>(`/admin/warehouses/${wid}`), [wid])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('common.notFound')} onRetry={reload} />
  return (
    <>
      <ProfileForm w={data} wid={wid} onSaved={onSaved} />
    </>
  )
}
