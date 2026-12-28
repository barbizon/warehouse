import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { uploadAvatar } from '../image'
import { Field, Msg } from '../components/Feedback'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { useAction } from '../util'
import { navigate } from '../router'
import { StoreApply } from '../components/StoreApply'
import { MoreWarehouses } from '../components/QuotaDialog'
import { PasswordInput } from '../components/PasswordInput'

export default function Account() {
  const { user, updateUser, signOut } = useSession()
  const { t, rich } = useI18n()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const act = useAction()
  const photo = useAction()
  const del = useAction()
  const [deleting, setDeleting] = useState(false)
  const [delPassword, setDelPassword] = useState('')

  if (!user) {
    return (
      <>
        <h1>{t('account.title')}</h1>
        <p>{rich('account.signInPrompt', [c => <a href="#/login?next=%2Faccount">{c}</a>])}</p>
      </>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!current) return act.fail(t('account.enterCurrent'))
    const min = user.role === 'visitor' ? 8 : 10
    if (next.length < min) return act.fail(t('account.tooShort', { min }))
    if (next !== confirm) return act.fail(t('account.mismatch'))
    return act.run(async () => {
      await api.put('/auth/password', { current_password: current, new_password: next }, { keepSession: true })
      setCurrent('')
      setNext('')
      setConfirm('')
      return t('account.changed')
    })
  }

  const removeAccount = (e: FormEvent) => {
    e.preventDefault()
    if (!delPassword) return del.fail(t('account.enterPassword'))
    return del.run(async () => {
      await api.del('/me', { password: delPassword }, { keepSession: true })
      signOut()
      navigate('/')
    })
  }

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    photo.run(async () => updateUser({ ...user, avatar_url: await uploadAvatar(f) }))
  }

  // For now the account page only changes the password: one title, who you are, the form.
  return (
    <div className="auth account">
      <h1>{t('account.changePassword')}</h1>
      <div className="account-who">
        <label className={user.avatar_url ? 'me-avatar avatar-pick has-img' : 'me-avatar avatar-pick'} title={t('avatar.change')} aria-busy={photo.busy}>
          <input type="file" accept="image/*" className="sr-only" aria-label={t('avatar.change')} onChange={pick} disabled={photo.busy} />
          <Avatar user={user} />
          <span className="avatar-cam" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
          </span>
        </label>
        <div className="grow">
          <strong>{user.name}</strong>
          <div className="muted small"><bdi dir="ltr">{user.email}</bdi> · {t(`role.${user.role}`)}</div>
          {photo.busy && <span className="muted small">{t('image.uploading')}</span>}
          <Msg error={photo.error} />
        </div>
      </div>

      <form className="form" onSubmit={submit} noValidate>
        <Field label={t('account.current')}><PasswordInput autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
        <Field label={t('account.new')} hint={t('account.atLeast', { min: user.role === 'visitor' ? 8 : 10 })}><PasswordInput autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
        <Field label={t('account.repeat')}><PasswordInput autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('account.changePassword')}</button>
        <Msg error={act.error} ok={act.ok} />
      </form>

      {user.role === 'visitor' && <StoreApply />}
      {user.role === 'owner' && ((user.warehouses?.length ?? 1) < (user.max_warehouses ?? 1)
        ? <StoreApply more={user.max_warehouses} />
        : user.warehouse_id && <MoreWarehouses wid={user.warehouse_id} />)}

      {user.role === 'visitor' && (deleting ? (
        <form className="form delete-account" onSubmit={removeAccount} noValidate>
          <p className="small">{t('account.deleteWarn')}</p>
          <Field label={t('account.password')}><PasswordInput autoComplete="current-password" value={delPassword} onChange={e => setDelPassword(e.target.value)} /></Field>
          <div className="form-actions">
            <button className="btn btn-danger" type="submit" disabled={del.busy}>{t('account.deleteConfirm')}</button>
            <button className="btn btn-ghost" type="button" onClick={() => { setDeleting(false); setDelPassword('') }}>{t('common.cancel')}</button>
          </div>
          <Msg error={del.error} />
        </form>
      ) : (
        <button type="button" className="link-btn danger-link" onClick={() => setDeleting(true)}>{t('account.delete')}</button>
      ))}
    </div>
  )
}
