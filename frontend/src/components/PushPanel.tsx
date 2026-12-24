import { useEffect, useState } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { disablePush, enablePush, getPushState } from '../push'
import type { Key } from '../i18n'
import type { PushState } from '../push'
import { useAction } from '../util'
import { Msg } from './Feedback'

const PUSH_TEXT = {
  unsupported: 'push.unsupported',
  unconfigured: 'push.unconfigured',
  blocked: 'push.blocked',
  disabled: 'push.disabled',
  enabled: 'push.enabled',
} as const satisfies Record<PushState, Key>

/** Turn push notifications on or off for this device; `hint` replaces the text shown while they are off. */
export function PushPanel({ hint }: { hint?: string }) {
  const { t } = useI18n()
  const [state, setState] = useState<PushState | null>(null)
  const toggle = useAction()
  const test = useAction()

  const refresh = () => getPushState().then(setState, () => setState('unsupported'))
  useEffect(() => {
    refresh()
  }, [])

  const enable = () =>
    toggle.run(async () => {
      await enablePush()
      await refresh()
      return t('push.nowOn')
    })
  const disable = () =>
    toggle.run(async () => {
      await disablePush()
      await refresh()
      return t('push.nowOff')
    })
  const sendTest = () =>
    test.run(async () => {
      await api.post('/push/test')
      return t('push.testSent')
    })

  return (
    <section className="panel" aria-labelledby="push-h">
      <h2 id="push-h">{t('push.title')}</h2>
      {state === null ? <p className="muted">{t('push.checking')}</p> : <p>{state === 'disabled' && hint ? hint : t(PUSH_TEXT[state])}</p>}
      {state === 'disabled' && (
        <>
          <button type="button" className="btn" onClick={enable} disabled={toggle.busy}>
            {toggle.busy ? t('push.enabling') : t('push.enable')}
          </button>
          <p className="muted small">{t('push.iphone')}</p>
        </>
      )}
      {state === 'enabled' && (
        <div className="row">
          <button type="button" className="btn" onClick={sendTest} disabled={test.busy}>
            {test.busy ? t('common.sending') : t('push.test')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={disable} disabled={toggle.busy}>{t('push.turnOff')}</button>
        </div>
      )}
      <Msg error={toggle.error} ok={toggle.ok} />
      <Msg error={test.error} ok={test.ok} />
    </section>
  )
}

