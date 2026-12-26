import { useEffect, useState } from 'react'
import { api } from '../api'
import { loginHref } from '../router'
import { ErrorBox, Loading, Msg } from '../components/Feedback'
import { PushPanel } from '../components/PushPanel'
import { useI18n } from '../i18n'
import type { Key } from '../i18n'
import { getPushState } from '../push'
import type { PushState } from '../push'
import { useSession } from '../session'
import { useAction, useAsync } from '../util'

type Mine = { kind: string; enabled: boolean; site_enabled: boolean; group: 'admin' | 'owner' | 'visitor' }

/** Every signed-in person: allow notifications on this device, and choose which ones they want. */
export default function Notifications() {
  const { t, rich } = useI18n()
  const { user } = useSession()
  if (!user) {
    return (
      <>
        <h1>{t('push.title')}</h1>
        <p>{rich('myNotif.signIn', [c => <a href={loginHref('/notifications')}>{c}</a>])}</p>
      </>
    )
  }
  return <NotificationsBody admin={user.role === 'superadmin'} />
}

function NotificationsBody({ admin }: { admin: boolean }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Mine[]>('/me/notifications'), [])
  const [list, setList] = useState<Mine[] | null>(null)
  const [device, setDevice] = useState<PushState | null>(null)
  const act = useAction()
  const test = useAction()
  useEffect(() => { getPushState().then(setDevice, () => setDevice('unsupported')) }, [])
  const rows = list ?? data

  const toggle = (k: Mine) => act.run(async () => {
    await api.put(`/me/notifications/${k.kind}`, { enabled: !k.enabled })
    setList((rows ?? []).map(r => (r.kind === k.kind ? { ...r, enabled: !k.enabled } : r)))
  })

  return (
    <>
      <header className="page-head">
        <div className="title-row">
          <h1>{t('push.title')}</h1>
          <p className="tab-desc">{t('myNotif.desc')}</p>
        </div>
      </header>
      <PushPanel />
      {device === 'enabled' && (
        <div className="notif-device">
          <span className="notif-device-dot" aria-hidden="true" />
          <span>{t('push.enabled')}</span>
          <button type="button" className="link-btn" disabled={test.busy} onClick={() => test.run(async () => { await api.post('/push/test', {}); return t('push.testSent') })}>{t('push.test')}</button>
        </div>
      )}
      <Msg error={test.error} ok={test.ok} />
      {loading && !rows ? <Loading /> : error || !rows ? <ErrorBox message={error} onRetry={reload} /> : (
        <>{(['admin', 'owner', 'visitor'] as const).filter(g => rows.some(r => r.group === g)).map(g => (
        <section key={g} className="notif-group">
        {rows.some(r => r.group !== g) && <h2 className="notif-group-title">{t(`myNotif.group.${g}`)}</h2>}
        <ul className="notif-list">
          {rows.filter(r => r.group === g).map(k => {
            const on = k.enabled && k.site_enabled
            return (
              <li key={k.kind} className={on ? 'notif-row' : 'notif-row is-off'}>
                <div className="notif-text">
                  <strong>{t(`notif.${k.kind}.title` as Key)}</strong>
                  <p>{t(`notif.${k.kind}.when` as Key)}</p>
                  {!k.site_enabled && <p className="notif-site-off">{t('myNotif.siteOff')}</p>}
                </div>
                <button type="button" role="switch" aria-checked={on} className="switch" disabled={act.busy || !k.site_enabled}
                  aria-label={t(`notif.${k.kind}.title` as Key)} onClick={() => toggle(k)}>
                  <span className="switch-knob" />
                </button>
              </li>
            )
          })}
        </ul>
        </section>
        ))}</>
      )}
      <Msg error={act.error} />
      {admin && <p className="muted small"><a href="#/admin?tab=notifications">{t('myNotif.siteLink')}</a></p>}
    </>
  )
}
