import { toggleFavorite, useFavCount, useFavorites } from '../favorites'
import { useI18n } from '../i18n'
import { loginHref, navigate } from '../router'
import { useSession } from '../session'

/** Heart that adds or removes an item from favorites, with how many people hearted it. */
export function FavButton({ id, name, count }: { id: string; name: string; count: number }) {
  const { t } = useI18n()
  const on = useFavorites().includes(id)
  const n = useFavCount(id, count)
  const { user } = useSession()
  return (
    <button type="button" className={on ? 'fav-btn is-on' : 'fav-btn'} aria-pressed={on} aria-label={t(on ? 'fav.remove' : 'fav.add', { name })}
      onClick={e => {
        e.preventDefault()
        e.stopPropagation()
        // Signed out: the heart only shows the count; a tap goes to sign in.
        if (!user) return navigate(loginHref(location.hash.slice(1) || '/').slice(1))
        void toggleFavorite(id)
      }}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" /></svg>
      {n > 0 && <span className="fav-n">{n}</span>}
    </button>
  )
}
