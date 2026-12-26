// A slightly wobbly circle, like a hand-cut price sticker. Fixed points, so every sticker looks the same.
const R = [22, 21.2, 22.6, 21.5, 22.3, 21, 22.8, 21.6, 22.1, 21.3, 22.7, 21.8, 22.2, 21.1, 22.5, 21.7]
const PATH = R.map((r, i) => {
  const a = (i / R.length) * Math.PI * 2
  return `${i === 0 ? 'M' : 'L'}${(26 + r * Math.cos(a)).toFixed(1)} ${(26 + r * Math.sin(a)).toFixed(1)}`
}).join(' ') + 'Z'

/** Round "-25%" sticker that sits over the photo's corner. */
export function DiscountSticker({ pct, label }: { pct: number; label: string }) {
  return (
    <span className="disc-sticker" role="img" aria-label={label}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <path d={PATH} className="disc-sticker-bg" />
        <path d={PATH} className="disc-sticker-line" transform="rotate(9 26 26) scale(.86) translate(4.2 4.2)" />
      </svg>
      <bdi dir="ltr">{pct}%</bdi>
    </span>
  )
}
