import { useState } from 'react'
import { API_ORIGIN } from '../api'
import { useI18n } from '../i18n'

const justPostedKey = 'warehouse.justPosted'
/** Remember what was just published, so its page can offer to share it once. */
export const markJustPosted = (id: string) => sessionStorage.setItem(justPostedKey, id)
const takeJustPosted = (id: string) => {
  const hit = sessionStorage.getItem(justPostedKey) === id
  if (hit) sessionStorage.removeItem(justPostedKey)
  return hit
}

const ShareIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
  </svg>
)
const FacebookIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 8V6.5c0-.8.2-1.3 1.4-1.3H17V2.2c-.3 0-1.3-.2-2.5-.2C12 2 10.5 3.5 10.5 6.2V8H8v3.2h2.5V22H14V11.2h2.7l.4-3.2z" /></svg>
)

type Props = { kind: 'item' | 'sale'; id: string; title: string; text: string }

/**
 * Share on the phone's share menu (Facebook app, groups, WhatsApp…), or in Facebook's share window when the
 * device has no share menu. The link is the share page, so Facebook shows this item's photo and details.
 * The post text is copied too: Facebook does not let a site fill in the text, so it is ready to paste.
 */
export function ShareButtons({ kind, id, title, text }: Props) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const url = `${API_ORIGIN}/share/${kind}/${id}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${text}\n${url}`); setCopied(true); setTimeout(() => setCopied(false), 4000) } catch { /* clipboard may be refused; sharing still works */ }
  }
  const facebook = async () => {
    await copy()
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank', 'noopener')
  }
  const share = async () => {
    await copy()
    if (navigator.share) {
      try { await navigator.share({ title, text, url }) } catch { /* closed by the user */ }
    } else {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank', 'noopener')
    }
  }
  return (
    <div className="share-row">
      <button type="button" className="share-btn" onClick={share}><ShareIcon />{t('share.share')}</button>
      <button type="button" className="share-btn is-fb" onClick={facebook} aria-label={t('share.facebook')} title={t('share.facebook')}><FacebookIcon /></button>
      {copied && <span className="share-copied" role="status">{t('share.copied')}</span>}
    </div>
  )
}

/** Shown once on the page of something just published: one tap to share it. */
export function JustPostedShare(props: Props) {
  const { t } = useI18n()
  const [show] = useState(() => takeJustPosted(props.id))
  if (!show) return null
  return (
    <div className="just-posted">
      <strong>{t('share.posted')}</strong>
      <span className="muted small">{t('share.postedHint')}</span>
      <ShareButtons {...props} />
    </div>
  )
}
