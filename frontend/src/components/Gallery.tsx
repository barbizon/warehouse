import { useRef, useState } from 'react'
import { imageSrc } from '../api'
import { useI18n } from '../i18n'

export function Gallery({ urls, alt }: { urls: string[]; alt: string }) {
  const { t, lang } = useI18n()
  const track = useRef<HTMLDivElement>(null)
  // scrollLeft runs negative in right-to-left containers
  const sign = lang === 'he' ? -1 : 1
  const [index, setIndex] = useState(0)

  if (urls.length === 0) return <div className="gallery-empty" role="img" aria-label={t('gallery.noneAria')}>{t('gallery.none')}</div>

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    el.scrollTo({ left: sign * i * el.clientWidth, behavior: 'smooth' })
    setIndex(i)
  }
  const onScroll = () => {
    const el = track.current
    if (!el || !el.clientWidth) return
    setIndex(Math.round((sign * el.scrollLeft) / el.clientWidth))
  }

  return (
    <div className="gallery">
      <div className="gallery-track" ref={track} onScroll={onScroll} tabIndex={0} aria-label={t('gallery.photosOf', { name: alt })}>
        {urls.map((u, i) => (
          <img key={u + i} src={imageSrc(u)} alt={t('gallery.photoN', { name: alt, n: i + 1, total: urls.length })} loading={i === 0 ? 'eager' : 'lazy'} />
        ))}
      </div>
      {urls.length > 1 && (
        <>
          <div className="gallery-count" aria-hidden="true"><bdi dir="ltr">{index + 1} / {urls.length}</bdi></div>
          <div className="gallery-thumbs">
            {urls.map((u, i) => (
              <button key={u + i} type="button" className={i === index ? 'thumb is-active' : 'thumb'} onClick={() => go(i)} aria-label={t('gallery.show', { n: i + 1 })} aria-current={i === index}>
                <img src={imageSrc(u)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
