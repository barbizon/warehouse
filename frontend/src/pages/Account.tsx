import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { Field, Msg } from '../components/Feedback'
import { navigate } from '../router'
import { useSession } from '../session'
import { useAction } from '../util'

export default function Account() {
  const { user, signOut } = useSession()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const act = useAction()

  if (!user) {
    return (
      <>
        <h1>Account</h1>
        <p><a href="#/login?next=%2Faccount">Sign in</a> to manage your account.</p>
      </>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!current) return act.fail('Enter your current password.')
    const min = user.role === 'visitor' ? 8 : 10
    if (next.length < min) return act.fail(`New password must be at least ${min} characters.`)
    if (next !== confirm) return act.fail('The new passwords do not match.')
    return act.run(async () => {
      await api.put('/auth/password', { current_password: current, new_password: next }, { keepSession: true })
      setCurrent('')
      setNext('')
      setConfirm('')
      return 'Password changed.'
    })
  }

  return (
    <div className="auth">
      <h1>Account</h1>
      <p>
        <strong>{user.name}</strong>
        <br />
        <span className="muted">{user.email ?? user.username} · {user.role}</span>
      </p>

      <section className="panel">
        <h2>Change password</h2>
        <form className="form" onSubmit={submit} noValidate>
          <Field label="Current password"><input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} /></Field>
          <Field label="New password" hint={`At least ${user.role === 'visitor' ? 8 : 10} characters`}><input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} /></Field>
          <Field label="Repeat new password"><input type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></Field>
          <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Change password'}</button>
          <Msg error={act.error} ok={act.ok} />
        </form>
      </section>

      <button type="button" className="btn btn-ghost" onClick={() => { signOut(); navigate('/') }}>Sign out</button>
    </div>
  )
}
