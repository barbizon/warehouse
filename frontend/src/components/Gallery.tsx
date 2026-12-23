import { useRef, useState } from 'react'
import { imageSrc } from '../api'

export function Gallery({ urls, alt }: { urls: string[]; alt: string }) {
  const track = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)

  if (urls.length === 0) return <div className="gallery-empty" role="img" aria-label="No photo available">No photo yet</div>

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
    setIndex(i)
  }
  const onScroll = () => {
    const el = track.current
    if (!el || !el.clientWidth) return
    setIndex(Math.round(el.scrollLeft / el.clientWidth))
  }

  return (
    <div className="gallery">
      <div className="gallery-track" ref={track} onScroll={onScroll} tabIndex={0} aria-label={`Photos of ${alt}`}>
        {urls.map((u, i) => (
          <img key={u + i} src={imageSrc(u)} alt={`${alt} — photo ${i + 1} of ${urls.length}`} loading={i === 0 ? 'eager' : 'lazy'} />
        ))}
      </div>
      {urls.length > 1 && (
        <>
          <div className="gallery-count" aria-hidden="true">{index + 1} / {urls.length}</div>
          <div className="gallery-thumbs">
            {urls.map((u, i) => (
              <button key={u + i} type="button" className={i === index ? 'thumb is-active' : 'thumb'} onClick={() => go(i)} aria-label={`Show photo ${i + 1}`} aria-current={i === index}>
                <img src={imageSrc(u)} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
