import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Field, Msg } from '../components/Feedback'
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
  const { act, submit, next } = useAuthForm(() => '/')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!EMAIL_RE.test(email.trim())) return act.fail('Enter a valid email address.')
    if (!password) return act.fail('Enter your password.')
    submit(() => api.post<AuthResult>('/auth/login', { email: email.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>Sign in</h1>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label="Email"><input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Signing in…' : 'Sign in'}</button>
        <Msg error={act.error} />
      </form>
      <p>New here? <a href={`#/register${nextSuffix(next)}`}>Create an account</a></p>
    </div>
  )
}

export function Register() {
  const { act, submit, next } = useAuthForm(() => '/')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return act.fail('Enter your name.')
    if (!EMAIL_RE.test(email.trim())) return act.fail('Enter a valid email address.')
    if (password.length < 8) return act.fail('Password must be at least 8 characters.')
    submit(() => api.post<AuthResult>('/auth/register', { name: name.trim(), email: email.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>Create an account</h1>
      <p className="muted">One account works for every warehouse. Use it to RSVP to openings and send requests.</p>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label="Name"><input autoComplete="name" value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Email"><input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password" hint="At least 8 characters"><input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Creating…' : 'Create account'}</button>
        <Msg error={act.error} />
      </form>
      <p>Already registered? <a href={`#/login${nextSuffix(next)}`}>Sign in</a></p>
    </div>
  )
}

export function StaffLogin() {
  const { act, submit } = useAuthForm(() => '/admin')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return act.fail('Enter your username.')
    if (!password) return act.fail('Enter your password.')
    submit(() => api.post<AuthResult>('/auth/staff-login', { username: username.trim(), password }))
  }

  return (
    <div className="auth">
      <h1>Warehouse staff</h1>
      <form className="form" onSubmit={onSubmit} noValidate>
        <Field label="Username"><input autoComplete="username" autoCapitalize="none" value={username} onChange={e => setUsername(e.target.value)} /></Field>
        <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Signing in…' : 'Sign in'}</button>
        <Msg error={act.error} />
      </form>
      <p className="muted small">Visitor? <a href="#/login">Sign in here</a>.</p>
    </div>
  )
}
