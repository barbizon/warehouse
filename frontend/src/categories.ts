import { useCollections } from './collections'
import { useI18n } from './i18n'
import type { Collection } from './types'

export const NO_CATEGORY = 'unspecified'

/** The managed categories, plus the category name in the current language. */
export function useCategories() {
  const { list } = useCollections()
  const { t, lang } = useI18n()
  const label = (c: Collection) => (lang === 'he' ? c.name : c.name_en || c.name)
  const name = (slug: string) => {
    const c = list.find(x => x.slug === slug)
    return c ? label(c) : t('cat.unspecified')
  }
  // Sorted the way the admin orders the list; unknown ones last.
  const sort = (slugs: string[]) => {
    const at = (s: string) => { const i = list.findIndex(c => c.slug === s); return i < 0 ? 999 : i }
    return [...slugs].sort((a, b) => at(a) - at(b))
  }
  return { list, name, label, sort }
}
