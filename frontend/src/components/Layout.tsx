import type { ReactNode } from 'react'
import { useRoute } from '../router'
import { isStaff, useSession } from '../session'
import { HomeIcon, InboxIcon, KeyIcon, UserIcon } from './Icons'

type Tab = { href: string; label: string; icon: ReactNode; active: boolean }

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useSession()
  const { path } = useRoute()

  const tabs: Tab[] = [
    { href: '#/', label: 'Warehouses', icon: <HomeIcon />, active: path === '/' || path.startsWith('/w/') || path.startsWith('/item/') },
  ]
  if (!isStaff(user)) {
    tabs.push({ href: '#/requests', label: 'My requests', icon: <InboxIcon />, active: path === '/requests' })
  }
  if (isStaff(user)) {
    tabs.push({ href: '#/admin', label: 'Admin', icon: <KeyIcon />, active: path === '/admin' })
  }
  tabs.push(
    user
      ? { href: '#/account', label: 'Account', icon: <UserIcon />, active: path === '/account' }
      : { href: '#/login', label: 'Sign in', icon: <UserIcon />, active: ['/login', '/register', '/staff'].includes(path) },
  )

  const skip = () => document.getElementById('main')?.focus()

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={skip}>Skip to content</button>
      <header className="topbar">
        <div className="wrap topbar-in">
          <a className="brand" href="#/">The Warehouse</a>
          <nav className="nav" aria-label="Main">
            {tabs.map(t => (
              <a key={t.href} href={t.href} className={t.active ? 'nav-link is-active' : 'nav-link'} aria-current={t.active ? 'page' : undefined}>
                {t.icon}
                <span>{t.label}</span>
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="wrap main">
        {children}
      </main>
      <footer className="footer">
        <div className="wrap footer-in">
          <span>The Warehouse — objects with a past.</span>
          {isStaff(user) ? (
            <a href="#/admin">Admin</a>
          ) : (
            <a href="#/staff">Warehouse staff sign in</a>
          )}
        </div>
      </footer>
    </div>
  )
}
