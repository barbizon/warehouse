import type { ReactNode } from 'react'

// What a page shows in place of an empty list: a picture, a line, and somewhere to go next.
export function Nothing({ title, text, children }: { title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="nothing">
      <span className="nothing-art" aria-hidden="true">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 10h16v10H4z" /><path d="m4 10-2-3 7-2 3 5M20 10l2-3-7-2-3 5M10 14h4" />
        </svg>
      </span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {children}
    </div>
  )
}
