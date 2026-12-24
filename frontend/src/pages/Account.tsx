import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Field, Msg } from '../components/Feedback'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { useAction } from '../util'

export default function Account() {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const act = useAction()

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

  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

  // One screen, no frames: who you are, then the password form.
  return (
    <div className="auth account">
      <h1>{t('account.title')}</h1>
      <div className="account-who">
        <span className="me-avatar" aria-hidden="true">{initials}</span>
        <div>
          <strong>{user.name}</strong>
          <div className="muted small"><bdi dir="ltr">{user.email}</bdi> · {t(`role.${user.role}`)}</div>
        </div>
      </div>

      <h2>{t('account.changePassword')}</h2>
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
