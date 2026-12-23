export function WarehouseNav({ slug, current }: { slug: string; current: 'home' | 'collection' | 'news' }) {
  const links = [
    { key: 'home', href: `#/w/${slug}`, label: 'Overview' },
    { key: 'collection', href: `#/w/${slug}/collection`, label: 'Collection' },
    { key: 'news', href: `#/w/${slug}/news`, label: 'News' },
  ] as const
  return (
    <nav className="subnav" aria-label="Warehouse sections">
      {links.map(l => (
        <a key={l.key} href={l.href} className={l.key === current ? 'is-active' : ''} aria-current={l.key === current ? 'page' : undefined}>
          {l.label}
        </a>
      ))}
    </nav>
  )
}
