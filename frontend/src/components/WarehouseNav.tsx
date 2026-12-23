import { useI18n } from '../i18n'

export function WarehouseNav({ slug, current }: { slug: string; current: 'home' | 'collection' | 'news' }) {
  const { t } = useI18n()
  const links = [
    { key: 'home', href: `#/w/${slug}`, label: t('wnav.overview') },
    { key: 'collection', href: `#/w/${slug}/collection`, label: t('wnav.collection') },
    { key: 'news', href: `#/w/${slug}/news`, label: t('wnav.news') },
  ] as const
  return (
    <nav className="subnav" aria-label={t('wnav.aria')}>
      {links.map(l => (
        <a key={l.key} href={l.href} className={l.key === current ? 'is-active' : ''} aria-current={l.key === current ? 'page' : undefined}>
          {l.label}
        </a>
      ))}
    </nav>
  )
}
