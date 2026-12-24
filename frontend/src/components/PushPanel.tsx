import { useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { enablePush, getPushState } from '../push'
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

  // Only shown while notifications are off on this device (or blocked); nothing once they are on.
  if (state !== 'disabled' && state !== 'blocked') return null
  return (
    <section className="push-banner" aria-labelledby="push-h">
      <span className="push-bell" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
      </span>
      <div className="push-text">
        <h2 id="push-h">{t('push.title')}</h2>
        <p>{state === 'disabled' && hint ? hint : t(PUSH_TEXT[state])}</p>
        {state === 'disabled' && /iPhone|iPad/.test(navigator.userAgent) && <p className="push-ios">{t('push.iphone')}</p>}
        <Msg error={toggle.error} ok={toggle.ok} />
      </div>
      {state === 'disabled' && (
        <button type="button" className="btn btn-sm push-go" onClick={enable} disabled={toggle.busy}>
          {toggle.busy ? t('push.enabling') : t('push.enable')}
        </button>
      )}
    </section>
  )
}

