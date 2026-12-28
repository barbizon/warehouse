import { useCurrentCollection } from '../collections'
import { useCategories } from '../categories'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { REQUESTS_SEEN } from '../pages/StaffRequests'
import { navigate, useRoute } from '../router'
import { isStaff, useSession } from '../session'
import { Avatar } from './Avatar'
import { BellIcon, GearIcon, GridIcon, HeartIcon, HomeIcon, InboxIcon, InfoIcon, LogoutIcon, ShieldIcon, PlusIcon, SearchIcon, UserIcon } from './Icons'
import { setFavoritesUser, useFavorites } from '../favorites'
import { PostWizard } from './PostWizard'
import { SearchBar } from '../pages/Search'
import { UploadOverlay } from './UploadOverlay'
import { useMyItems } from '../seller'

type Tab = { href: string; label: string; icon: ReactNode; active: boolean }

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useSession()
  const { t, lang, setLang } = useI18n()
  const { path } = useRoute()
  const [posting, setPosting] = useState(false)
  // A user without a warehouse gets + while posting is open to users, and "My items" once they have any.
  const mine = useMyItems(path).data
  const [searching, setSearching] = useState(false)
  useEffect(() => setSearching(false), [path])
  useEffect(() => {
    if (!searching) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSearching(false)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [searching])

  const tabs: Tab[] = [
    { href: '#/', label: t('nav.warehouses'), icon: <HomeIcon />, active: path === '/' || path.startsWith('/w/') || path.startsWith('/item/') },
  ]
  if (!isStaff(user)) {
    tabs.push({ href: '#/requests', label: t('nav.requests'), icon: <InboxIcon />, active: path === '/requests' })
  }
  const unseen = useUnseenRequests(isStaff(user), path)

  const skip = () => document.getElementById('main')?.focus()
  const col = useCurrentCollection()
  const cat = useCategories()

  return (
    <div className="shell">
      <button type="button" className="skip" onClick={skip}>{t('nav.skip')}</button>
      <UploadOverlay />
      <header className="wrap top">
        <span className="brand-wrap">
          <a className="brand" href="#/">{t('brand.name')}</a>
          {col && (
            <span className="brand-col">
              <a href={`#/c/${col.slug}`}><bdi>{cat.label(col)}</bdi></a>
              <a href="#/" className="brand-col-x" aria-label={t('col.backAll')} title={t('col.backAll')}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </a>
            </span>
          )}
        </span>
        <div className="top-actions">
          {((user?.role === 'owner' && user.warehouse_active !== false) || mine?.open) && (
            <button type="button" className="me add" aria-label={t('post.add')} title={t('post.add')} onClick={() => setPosting(true)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          )}
          <MeMenu unseen={unseen} myItems={!!mine && (mine.open || mine.items.length > 0)} />
        </div>
        {posting && <PostWizard sellerPhotos={user?.role === 'visitor' ? mine?.max_photos : undefined} onClose={() => setPosting(false)} />}
      </header>
      {searching && (
        <div className="float-search">
          <SearchBar autoFocus onDone={() => setSearching(false)} />
        </div>
      )}
      <nav className="nav" aria-label={t('nav.main')}>
        <div className="nav-in">
          {tabs.slice(0, 1).map(t => (
            <a key={t.href} href={t.href} className={t.active ? 'nav-link is-active' : 'nav-link'} aria-current={t.active ? 'page' : undefined}>
              {t.icon}
              <span>{t.label}</span>
            </a>
          ))}
          <button type="button" className={searching || path === '/search' ? 'nav-link is-active' : 'nav-link'} aria-expanded={searching} onClick={() => setSearching(v => !v)}>
            <SearchIcon />
            <span>{t('search.go')}</span>
          </button>
          {tabs.slice(1).map(t => (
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

function MeMenu({ unseen, myItems }: { unseen: number; myItems: boolean }) {
  const { user, signOut } = useSession()
  useEffect(() => setFavoritesUser(user?.id ?? null), [user?.id])
  const favCount = useFavorites().length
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

  return (
    <div className="me-box" ref={box}>
      <button type="button" className={user ? 'me is-in' : 'me'} aria-haspopup="menu" aria-expanded={open} aria-label={user?.name ?? t('nav.menu')} onClick={() => setOpen(!open)}>
        {user ? <Avatar user={user} /> : <UserIcon />}
        {unseen > 0 && <span className="me-dot" aria-hidden="true" />}
      </button>
      {open && <div className="me-backdrop" onClick={() => setOpen(false)} />}
      {open && (
        <div className="me-menu" role="menu">
          <button type="button" className="me-close" aria-label={t('post.close')} onClick={() => setOpen(false)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
          {user ? (
            <div className="me-head">
              <span className={user.avatar_url ? 'me-avatar has-img' : 'me-avatar'}><Avatar user={user} /></span>
              <p className="me-name">{user.name}</p>
              <bdi dir="ltr" className="me-mail">{user.email}</bdi>
              {isStaff(user) && <span className="me-role">{t(user.role === 'superadmin' ? 'role.superadmin' : 'role.owner')}</span>}
            </div>
          ) : (
            <div className="me-head">
              <span className="me-avatar"><UserIcon /></span>
              <p className="me-name">{t('menu.guest')}</p>
              <span className="me-mail">{t('menu.guestHint')}</span>
            </div>
          )}
          <nav className="me-links">
            {!user && (
              <>
                <a role="menuitem" href="#/login"><span className="me-ic"><UserIcon /></span>{t('nav.signIn')}</a>
                <a role="menuitem" href="#/register"><span className="me-ic"><PlusIcon /></span>{t('nav.register')}</a>
              </>
            )}
            {isStaff(user) && (
              <>
                <a role="menuitem" href="#/requests"><span className="me-ic"><InboxIcon /></span>{t('nav.staffRequests')}{unseen > 0 && <span className="me-count">{unseen}</span>}</a>
                <a role="menuitem" href="#/admin"><span className="me-ic"><GridIcon /></span>{t('nav.admin')}</a>
              </>
            )}
            {user?.role === 'visitor' && myItems && <a role="menuitem" href="#/my-items"><span className="me-ic"><GridIcon /></span>{t('myItems.title')}</a>}
            {user?.role === 'visitor' && <a role="menuitem" href="#/requests"><span className="me-ic"><InboxIcon /></span>{t('nav.requests')}</a>}
            {user && <a role="menuitem" href="#/notifications"><span className="me-ic"><BellIcon /></span>{t('push.title')}</a>}
            {user && <a role="menuitem" href="#/account"><span className="me-ic"><GearIcon /></span>{t('nav.account')}</a>}
{user &&             <a role="menuitem" href="#/favorites"><span className="me-ic"><HeartIcon /></span>{t('fav.title')}{favCount > 0 && <span className="me-count me-count-soft">{favCount}</span>}</a>}
            <a role="menuitem" href="#/about"><span className="me-ic"><InfoIcon /></span>{t('nav.about')}</a>
            <a role="menuitem" href="#/terms"><span className="me-ic"><ShieldIcon /></span>{t('terms.title')}</a>
          </nav>
          {user && <button type="button" role="menuitem" className="me-out" onClick={() => { signOut(); navigate('/') }}><span className="me-ic"><LogoutIcon /></span>{t('account.signOut')}</button>}
        </div>
      )}
    </div>
  )
}
