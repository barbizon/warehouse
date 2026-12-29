import { useEffect, useRef, useState } from 'react'

export type PickOption = { value: string; label: string; tone?: string }

// A drop-down whose choices look like the chosen value, in place of the system's list.
export function Pick({ label, value, options, disabled, onChange }: { label: string; value: string; options: PickOption[]; disabled?: boolean; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const current = options.find(o => o.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const away = (e: globalThis.PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <span className="pick" ref={box}>
      <button type="button" className={`pick-value ${current.tone ?? ''}`} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current.label}`} disabled={disabled} onClick={() => setOpen(!open)}>
        <bdi>{current.label}</bdi>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <span className="pick-menu" role="listbox" aria-label={label}>
          {options.map(o => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value} className={`pick-value ${o.tone ?? ''}`} onClick={() => { setOpen(false); if (o.value !== value) onChange(o.value) }}>
              <bdi>{o.label}</bdi>
              {o.value === value && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
