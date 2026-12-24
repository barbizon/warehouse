import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { REQUESTS_SEEN } from '../pages/StaffRequests'
import { navigate, useRoute } from '../router'
import { isStaff, useSession } from '../session'
import { GearIcon, GridIcon, HomeIcon, InboxIcon, LogoutIcon, SearchIcon, UserIcon } from './Icons'
import { PostWizard } from './PostWizard'

type Tab = { href: string; label: string; icon: ReactNode; active: boolean }

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useSession()
  const { t, lang, setLang } = useI18n()
  const { path } = useRoute()
  const [posting, setPosting] = useState(false)

  const tabs: Tab[] = [
    { href: '#/', label: t('nav.warehouses'), icon: <HomeIcon />, active: path === '/' || path.startsWith('/w/') || path.startsWith('/item/') },
  ]
  if (!isStaff(user)) {
    tabs.push({ href: '#/requests', label: t('nav.requests'), icon: <InboxIcon />, active: path === '/requests' })
  }
  const initials = user ? user.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() : ''
  const unseen = useUnseenRequests(isStaff(user), path)

  const skip = () => document.getElementById('main')?.focus()

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={skip}>{t('nav.skip')}</button>
      <header className="wrap top">
        <a className="brand" href="#/">{t('brand.name')}</a>
        <div className="top-actions">
          {user?.role === 'owner' && (
            <button type="button" className="me add" aria-label={t('post.add')} title={t('post.add')} onClick={() => setPosting(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          )}
          {user ? <MeMenu initials={initials} unseen={unseen} /> : (
            <a className="me" href="#/login" aria-label={t('nav.signIn')} title={t('nav.signIn')}><UserIcon /></a>
          )}
        </div>
        {posting && <PostWizard onClose={() => setPosting(false)} />}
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

// The round account button of a signed-in user: name, account, admin pages for staff, sign out.
// How many requests arrived since this staff member last opened the requests page; re-counted on every page change.
function useUnseenRequests(staff: boolean, path: string) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!staff) return setN(0)
    let live = true
    const count = () => api.get<{ count: number }>('/admin/requests/unseen').then(r => live && setN(r.count), () => {})
    count()
    window.addEventListener(REQUESTS_SEEN, count)
    return () => { live = false; window.removeEventListener(REQUESTS_SEEN, count) }
  }, [staff, path])
  return n
}

function MeMenu({ initials, unseen }: { initials: string; unseen: number }) {
  const { user, signOut } = useSession()
  const { t } = useI18n()
  const { path } = useRoute()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setOpen(false), [path])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  if (!user) return null

  return (
    <div className="me-box" ref={box}>
      <button type="button" className="me is-in" aria-haspopup="menu" aria-expanded={open} aria-label={user.name} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{initials}</span>
        {unseen > 0 && <span className="me-dot" aria-hidden="true" />}
      </button>
      {open && <div className="me-backdrop" onClick={() => setOpen(false)} />}
      {open && (
        <div className="me-menu" role="menu">
          <button type="button" className="me-close" aria-label={t('post.close')} onClick={() => setOpen(false)}>×</button>
          <div className="me-head">
            <span className="me-avatar" aria-hidden="true">{initials}</span>
            <p className="me-name">{user.name}</p>
            <bdi dir="ltr" className="me-mail">{user.email}</bdi>
            {isStaff(user) && <span className="me-role">{t(user.role === 'superadmin' ? 'role.superadmin' : 'role.owner')}</span>}
          </div>
          <nav className="me-links">
            {isStaff(user) ? (
              <>
                <a role="menuitem" href="#/admin/requests"><span className="me-ic"><InboxIcon /></span>{t('nav.staffRequests')}{unseen > 0 && <span className="me-count">{unseen}</span>}</a>
                <a role="menuitem" href="#/admin"><span className="me-ic"><GridIcon /></span>{t('nav.admin')}</a>
              </>
            ) : (
              <a role="menuitem" href="#/requests"><span className="me-ic"><SearchIcon /></span>{t('nav.requests')}</a>
            )}
            <a role="menuitem" href="#/account"><span className="me-ic"><GearIcon /></span>{t('nav.account')}</a>
          </nav>
          <button type="button" role="menuitem" className="me-out" onClick={() => { signOut(); navigate('/') }}><span className="me-ic"><LogoutIcon /></span>{t('account.signOut')}</button>
        </div>
      )}
    </div>
  )
}
