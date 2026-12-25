import type { ChangeEvent } from 'react'
import { useI18n } from '../i18n'
import { uploadImage } from '../image'
import { useAction } from '../util'
import { Msg } from './Feedback'
import { WarehouseLogo } from './WarehouseLogo'

/** The warehouse logo as a tappable picture with a camera badge: tap to pick a new image (camera or gallery on phones). */
export function LogoUpload({ url, onPicked, className = '' }: { url: string; onPicked: (url: string) => Promise<unknown> | void; className?: string }) {
  const { t } = useI18n()
  const act = useAction()
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    act.run(async () => { await onPicked(await uploadImage(file)) })
  }
  return (
    <span className={`logo-upload ${className}`}>
      <label className={act.busy ? 'logo-upload-btn is-busy' : 'logo-upload-btn'} title={t(url ? 'profile.logoChange' : 'profile.logoAdd')}>
        <input type="file" accept="image/*" className="sr-only" onChange={pick} disabled={act.busy} aria-label={t(url ? 'profile.logoChange' : 'profile.logoAdd')} />
        <WarehouseLogo url={url} className="is-lg" />
        <span className="logo-upload-badge" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4Z" /><circle cx="12" cy="13" r="3.5" /></svg>
        </span>
      </label>
      <Msg error={act.error} />
    </span>
  )
}
