import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Warehouse } from '../../types'
import { LogoUpload } from '../../components/LogoUpload'
import { WarehouseLogo } from '../../components/WarehouseLogo'
import { useSession } from '../../session'
import type { User } from '../../types'
import { useAction, useAsync } from '../../util'

function ProfileForm({ w, wid, onSaved }: { w: Warehouse; wid: string; onSaved?: () => void }) {
  const { t } = useI18n()
  const [name, setName] = useState(w.name)
  const [tagline, setTagline] = useState(w.tagline)
  const [description, setDescription] = useState(w.description)
  const [address, setAddress] = useState(w.address)
  const [logo, setLogo] = useState(w.logo_url)
  const [soldPrices, setSoldPrices] = useState(w.show_sold_prices ?? true)
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('platform.nameRequired'))
    return act.run(async () => {
      await api.put<Warehouse>(`/admin/warehouses/${wid}`, { name: name.trim(), tagline: tagline.trim(), description: description.trim(), address: address.trim(), logo_url: logo, show_sold_prices: soldPrices })
      onSaved?.()
      return t('profile.saved')
    })
  }

  return (
    <form className="form cols" onSubmit={submit} noValidate>
      <div className="profile-logo">
        <LogoUpload url={logo} onPicked={setLogo} />
        <span className="profile-logo-text">
          <strong>{t('profile.logo')}</strong>
          <span className="muted small">{t('profile.logoHint')}</span>
          {logo && <button type="button" className="link-btn small" onClick={() => setLogo('')}>{t('common.remove')}</button>}
        </span>
      </div>
      <Field label={t('common.name')}><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label={t('common.tagline')}><input value={tagline} onChange={e => setTagline(e.target.value)} /></Field>
      <Field label={t('common.address')}><input value={address} onChange={e => setAddress(e.target.value)} /></Field>
      <Field label={t('common.description')}><textarea rows={6} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <label className="check small"><input type="checkbox" checked={soldPrices} onChange={e => setSoldPrices(e.target.checked)} /> {t('profile.soldPrices')}</label>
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
      <OwnerWarehouses current={wid} />
      <header className="profile-head">
        <WarehouseLogo url={data.logo_url} />
        <span><span className="muted small">{t('profile.editing')}</span><strong><bdi>{data.name}</bdi></strong></span>
      </header>
      <ProfileForm key={data.id + data.logo_url} w={data} wid={wid} onSaved={() => { reload(); onSaved?.() }} />
    </>
  )
}

/** An owner of several warehouses picks which one to edit (it becomes the one they work on). */
function OwnerWarehouses({ current }: { current: string }) {
  const { t } = useI18n()
  const { user, updateUser } = useSession()
  const act = useAction()
  const list = user?.role === 'owner' ? user.warehouses ?? [] : []
  if (list.length < 2) return null
  return (
    <div className="wh-pick" role="group" aria-label={t('common.warehouse')}>
      {list.map(w => (
        <button key={w.id} type="button" className={w.id === current ? 'wh-pick-card is-on' : 'wh-pick-card'} aria-pressed={w.id === current} disabled={act.busy}
          onClick={() => w.id !== current && act.run(async () => { updateUser(await api.put<User>('/me/warehouse', { warehouse_id: w.id })) })}>
          <WarehouseLogo url={w.logo_url} className="is-sm" />
          <bdi>{w.name}</bdi>
        </button>
      ))}
      <Msg error={act.error} />
    </div>
  )
}
