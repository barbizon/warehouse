import { useI18n } from '../i18n'
import { useUploadProgress } from '../uploadProgress'

const R = 24
const LEN = 2 * Math.PI * R

/** Middle-of-screen card while photos upload: a filling ring with the percent, then the green check. */
export function UploadOverlay() {
  const { t } = useI18n()
  const s = useUploadProgress()
  if (s.phase === 'idle') return null
  if (s.phase === 'done') {
    return (
      <div className="sent-overlay" role="status">
        <div className="sent-card">
          <svg className="sent-svg" viewBox="0 0 52 52" aria-hidden="true">
            <circle className="sent-circle" cx="26" cy="26" r="24" />
            <path className="sent-tick" d="M15 27l7 7 15-16" />
          </svg>
          <p>{t('upload.done', { count: s.total })}</p>
        </div>
      </div>
    )
  }
  const pct = Math.min(100, Math.round(((s.done + s.frac) / Math.max(1, s.total)) * 100))
  return (
    <div className="upload-overlay" role="status" aria-live="polite">
      <div className="sent-card">
        <svg className="sent-svg" viewBox="0 0 52 52" aria-hidden="true">
          <circle className="up-track" cx="26" cy="26" r={R} />
          <circle className="up-bar" cx="26" cy="26" r={R} strokeDasharray={LEN} strokeDashoffset={LEN * (1 - pct / 100)} />
          <text className="up-pct" x="26" y="26" dominantBaseline="central" textAnchor="middle">{pct}%</text>
        </svg>
        <p className="up-text">{s.total > 1 ? t('upload.many', { n: Math.min(s.done + 1, s.total), total: s.total }) : t('upload.one')}</p>
      </div>
    </div>
  )
}
