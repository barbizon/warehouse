import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import { useRoute } from '../router'
import { isStaff, useSession } from '../session'
import { HomeIcon, InboxIcon, UserIcon } from './Icons'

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
  // The round account button: sign in, the visitor's account, or the staff admin pages.
  const me = !user
    ? { href: '#/login', label: t('nav.signIn') }
    : { href: isStaff(user) ? '#/admin' : '#/account', label: isStaff(user) ? t('nav.admin') : t('nav.account') }
  const initials = user ? user.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() : ''

  const skip = () => document.getElementById('main')?.focus()

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={skip}>{t('nav.skip')}</button>
      <header className="wrap top">
        <a className="brand" href="#/">{t('brand.name')}</a>
        <a className={user ? 'me is-in' : 'me'} href={me.href} aria-label={me.label} title={me.label}>
          {user ? <span aria-hidden="true">{initials}</span> : <UserIcon />}
        </a>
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
