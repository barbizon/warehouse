const p = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const HomeIcon = () => (
  <svg {...p}><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /><path d="M10 20v-6h4v6" /></svg>
)
export const InboxIcon = () => (
  <svg {...p}><path d="M4 13 6 5h12l2 8" /><path d="M4 13v6h16v-6h-5l-1 2h-4l-1-2Z" /></svg>
)
export const KeyIcon = () => (
  <svg {...p}><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l3 3" /></svg>
)
export const UserIcon = () => (
  <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>
)
