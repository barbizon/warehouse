import { useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { api } from '../api'
import { Avatar } from '../components/Avatar'
import { uploadAvatar } from '../image'
import { Field, Msg } from '../components/Feedback'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { useAction } from '../util'

export default function Account() {
  const { user, updateUser } = useSession()
  const { t, rich } = useI18n()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const act = useAction()
  const photo = useAction()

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

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    photo.run(async () => updateUser({ ...user, avatar_url: await uploadAvatar(f) }))
  }
  const removePhoto = () =>
    photo.run(async () => {
      await api.del('/me/avatar')
      updateUser({ ...user, avatar_url: '' })
    })

  // For now the account page only changes the password: one title, who you are, the form.
  return (
    <div className="auth account">
      <h1>{t('account.changePassword')}</h1>
      <div className="account-who">
        <span className={user.avatar_url ? 'me-avatar has-img' : 'me-avatar'}><Avatar user={user} /></span>
        <div className="grow">
          <strong>{user.name}</strong>
          <div className="muted small"><bdi dir="ltr">{user.email}</bdi> · {t(`role.${user.role}`)}</div>
          <div className="photo-actions">
            <label className="link-btn" aria-disabled={photo.busy}>
              <input type="file" accept="image/*" capture="user" className="sr-only" onChange={pick} disabled={photo.busy} />{t('avatar.camera')}
            </label>
            <label className="link-btn" aria-disabled={photo.busy}>
              <input type="file" accept="image/*" className="sr-only" onChange={pick} disabled={photo.busy} />{t('avatar.gallery')}
            </label>
            {user.avatar_url && <button type="button" className="link-btn muted" onClick={removePhoto} disabled={photo.busy}>{t('avatar.remove')}</button>}
          </div>
          {photo.busy && <span className="muted small">{t('image.uploading')}</span>}
          <Msg error={photo.error} />
        </div>
      </div>

      <form className="form" onSubmit={submit} noValidate>
        <Field label={t('account.current')}><input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
        <Field label={t('account.new')} hint={t('account.atLeast', { min: user.role === 'visitor' ? 8 : 10 })}><input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
        <Field label={t('account.repeat')}><input type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('account.changePassword')}</button>
        <Msg error={act.error} ok={act.ok} />
      </form>
    </div>
  )
}
