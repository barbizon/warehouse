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
      <header className="wrap top">
        <a className="brand" href="#/">{t('brand.name')}</a>
      </header>
      <nav className="nav" aria-label={t('nav.main')}>
        <div className="nav-in">
          {tabs.map(t => (
            <a key={t.href} href={t.href} className={t.active ? 'nav-link is-active' : 'nav-link'} aria-current={t.active ? 'page' : undefined}>
              {t.icon}
              <span>{t.label}</span>
            </a>
          ))}
          <button type="button" className="nav-link" lang={lang === 'he' ? 'en' : 'he'} aria-label={t('lang.switchAria')} onClick={() => setLang(lang === 'he' ? 'en' : 'he')}>
            <span className="nav-lang" aria-hidden="true">{lang === 'he' ? 'EN' : 'עב'}</span>
            <span>{t('lang.other')}</span>
          </button>
        </div>
      </nav>
      <main id="main" tabIndex={-1} className="wrap main">
        {children}
      </main>
    </div>
  )
}
