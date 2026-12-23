import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { useRoute } from '../router'
import { isStaff, useSession } from '../session'
import { HomeIcon, InboxIcon, KeyIcon, UserIcon } from './Icons'

type Tab = { href: string; label: string; icon: ReactNode; active: boolean }

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useSession()
  const { t, lang, setLang } = useI18n()
  const { path } = useRoute()

  const tabs: Tab[] = [
    { href: '#/', label: t('nav.warehouses'), icon: <HomeIcon />, active: path === '/' || path.startsWith('/w/') || path.startsWith('/item/') },
  ]
  if (!isStaff(user)) {
    tabs.push({ href: '#/requests', label: t('nav.requests'), icon: <InboxIcon />, active: path === '/requests' })
  }
  if (isStaff(user)) {
    tabs.push({ href: '#/admin', label: t('nav.admin'), icon: <KeyIcon />, active: path === '/admin' })
  }
  tabs.push(
    user
      ? { href: '#/account', label: t('nav.account'), icon: <UserIcon />, active: path === '/account' }
      : { href: '#/login', label: t('nav.signIn'), icon: <UserIcon />, active: ['/login', '/register', '/staff'].includes(path) },
  )

  const skip = () => document.getElementById('main')?.focus()

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={skip}>{t('nav.skip')}</button>
      <header className="topbar">
        <div className="wrap topbar-in">
          <a className="brand" href="#/">{t('brand.name')}</a>
          <div className="topbar-end">
          <nav className="nav" aria-label={t('nav.main')}>
            {tabs.map(t => (
              <a key={t.href} href={t.href} className={t.active ? 'nav-link is-active' : 'nav-link'} aria-current={t.active ? 'page' : undefined}>
                {t.icon}
                <span>{t.label}</span>
              </a>
            ))}
          </nav>
          <button type="button" className="lang-btn" lang={lang === 'he' ? 'en' : 'he'} aria-label={t('lang.switchAria')} onClick={() => setLang(lang === 'he' ? 'en' : 'he')}>
            {t('lang.other')}
          </button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap main">
        {children}
      </main>
      <footer className="footer">
        <div className="wrap footer-in">
          <span>{t('footer.tagline')}</span>
          {isStaff(user) ? (
            <a href="#/admin">{t('nav.admin')}</a>
          ) : (
            <a href="#/staff">{t('footer.staff')}</a>
          )}
        </div>
      </footer>
    </div>
  )
}
