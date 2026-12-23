import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Field, Msg } from '../components/Feedback'
import { useI18n } from '../i18n'
import { navigate, safeNext, useRoute } from '../router'
import { useSession } from '../session'
import type { AuthResult } from '../types'
import { EMAIL_RE, useAction } from '../util'

function useAuthForm(defaultNext: (role: string) => string) {
  const { signIn } = useSession()
  const { query } = useRoute()
  const act = useAction()
  const next = query.get('next')
  const submit = (call: () => Promise<AuthResult>) =>
    act.run(async () => {
      const res = await call()
      signIn(res)
      navigate(safeNext(next, defaultNext(res.user.role)))
    })
  return { act, submit, next }
}

const nextSuffix = (next: string | null) => (next ? `?next=${encodeURIComponent(next)}` : '')

export function Login() {
  const { t, rich } = useI18n()
  const { act, submit, next } = useAuthForm(() => '/')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) return act.fail(t('login.invalidEmail'))
    if (!password) return act.fail(t('login.enterPassword'))
    submit(() => api.post<AuthResult>('/auth/login', { email: email.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>{t('nav.signIn')}</h1>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label={t('common.email')}><input type="email" dir="ltr" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('common.password')}><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('login.signingIn') : t('nav.signIn')}</button>
        <Msg error={act.error} />
      </form>
      <p>{rich('login.newHere', [c => <a href={`#/register${nextSuffix(next)}`}>{c}</a>])}</p>
      <p className="muted small"><a href="#/staff">{t('footer.staff')}</a></p>
    </div>
  )
}

export function Register() {
  const { t, rich } = useI18n()
  const { act, submit, next } = useAuthForm(() => '/')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail(t('register.enterName'))
    if (!EMAIL_RE.test(email.trim())) return act.fail(t('login.invalidEmail'))
    if (password.length < 8) return act.fail(t('register.tooShort', { min: 8 }))
    submit(() => api.post<AuthResult>('/auth/register', { name: name.trim(), email: email.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>{t('register.title')}</h1>
      <p className="muted">{t('register.lede')}</p>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label={t('common.name')}><input autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('common.email')}><input type="email" dir="ltr" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label={t('common.password')} hint={t('account.atLeast', { min: 8 })}><input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.creating') : t('register.submit')}</button>
        <Msg error={act.error} />
      </form>
      <p>{rich('register.already', [c => <a href={`#/login${nextSuffix(next)}`}>{c}</a>])}</p>
    </div>
  )
}

export function StaffLogin() {
  const { t, rich } = useI18n()
  const { act, submit } = useAuthForm(() => '/admin')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return act.fail(t('staff.enterUsername'))
    if (!password) return act.fail(t('login.enterPassword'))
    submit(() => api.post<AuthResult>('/auth/staff-login', { username: username.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>{t('staff.title')}</h1>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label={t('common.username')}><input dir="ltr" autoComplete="username" autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value)} /></Field>
        <Field label={t('common.password')}><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('login.signingIn') : t('nav.signIn')}</button>
        <Msg error={act.error} />
      </form>
      <p className="muted small">{rich('staff.visitor', [c => <a href="#/login">{c}</a>])}</p>
    </div>
  )
}
