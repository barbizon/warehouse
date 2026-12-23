import type { Key } from './i18n'

// Fixed item categories, in display order. Keys match the API; labels come from the dictionaries.
export const CATEGORIES = ['furniture', 'tableware', 'kitchen', 'lighting', 'decor', 'textiles', 'unspecified'] as const
export type Category = (typeof CATEGORIES)[number]

export const categoryKey = (c: string) => `cat.${c}` as Key
export const sortCategories = (list: string[]) =>
  [...list].sort((a, b) => CATEGORIES.indexOf(a as Category) - CATEGORIES.indexOf(b as Category))
