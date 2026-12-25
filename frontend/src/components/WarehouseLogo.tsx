import { imageSrc } from '../api'

/** A warehouse's logo, or the house icon when it has none. */
export function WarehouseLogo({ url, className = '' }: { url?: string; className?: string }) {
  return (
    <span className={`wh-logo ${url ? 'has-img' : ''} ${className}`} aria-hidden="true">
      {url ? <img src={imageSrc(url)} alt="" loading="lazy" /> : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>
      )}
    </span>
  )
}
