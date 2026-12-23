import type { ReactNode } from 'react'
import { useI18n } from '../i18n'

export function Msg({ error, ok }: { error?: string; ok?: string }) {
  if (error) return <p className="msg msg-error" role="alert">{error}</p>
  if (ok) return <p className="msg msg-ok" role="status">{ok}</p>
  return null
}

export function Loading({ label }: { label?: string }) {
  const { t } = useI18n()
  return <p className="loading" role="status">{label ?? t('common.loading')}</p>
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n()
  return (
    <div className="msg msg-error" role="alert">
      {message}
      {onRetry && (
        <>
          {' '}
          <button type="button" className="link-btn" onClick={onRetry}>{t('common.tryAgain')}</button>
        </>
      )}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Badge({ tone, children }: { tone: 'ok' | 'warn' | 'muted' | 'sold' | 'info'; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}
