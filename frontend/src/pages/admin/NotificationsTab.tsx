import { useState } from 'react'
import { api } from '../../api'
import { ErrorBox, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Key } from '../../locales/en'
import { useAction, useAsync } from '../../util'

type Setting = { kind: string; enabled: boolean }

/** Main admin: which push notifications the site sends, with when each goes out and to whom. */
export default function NotificationsTab() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Setting[]>('/platform/notifications'), [])
  const [list, setList] = useState<Setting[] | null>(null)
  const act = useAction()
  const rows = list ?? data
  if (loading && !rows) return <Loading />
  if (error || !rows) return <ErrorBox message={error || t('common.notFound')} onRetry={reload} />

  const toggle = (k: Setting) => act.run(async () => {
    const saved = await api.put<Setting>(`/platform/notifications/${k.kind}`, { enabled: !k.enabled })
    setList(rows.map(r => (r.kind === saved.kind ? saved : r)))
  })

  return (
    <>
      <Msg error={act.error} />
      <ul className="notif-list">
        {rows.map(k => (
          <li key={k.kind} className={k.enabled ? 'notif-row' : 'notif-row is-off'}>
            <div className="notif-text">
              <strong>{t(`notif.${k.kind}.title` as Key)}</strong>
              <p><span className="notif-k">{t('notif.when')}</span> {t(`notif.${k.kind}.when` as Key)}</p>
              <p><span className="notif-k">{t('notif.who')}</span> {t(`notif.${k.kind}.who` as Key)}</p>
            </div>
            <button type="button" role="switch" aria-checked={k.enabled} className="switch" disabled={act.busy}
              aria-label={t(`notif.${k.kind}.title` as Key)} onClick={() => toggle(k)}>
              <span className="switch-knob" />
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">{t('notif.footnote')}</p>
    </>
  )
}
