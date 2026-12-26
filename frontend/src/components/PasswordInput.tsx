import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { useI18n } from '../i18n'

/** A password box with an eye button that shows or hides what was typed. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const { t } = useI18n()
  const [shown, setShown] = useState(false)
  return (
    <span className="pw-box">
      <input {...props} type={shown ? 'text' : 'password'} dir="ltr" autoCapitalize="none" spellCheck={false} />
      <button type="button" className="pw-eye" aria-label={t(shown ? 'common.hidePassword' : 'common.showPassword')} aria-pressed={shown}
        onMouseDown={e => e.preventDefault()} onClick={() => setShown(s => !s)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {shown && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </span>
  )
}
