import { useState } from 'react'
import { useCategories } from '../categories'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { ItemCard } from './ItemCard'
import { Nothing } from './Nothing'

const SOLD = 'sold'

// Items with one row of filters: everything, each category that has items, and sold.
export function ItemBrowser({ items, sold, limit }: { items: Item[]; sold: Item[]; limit?: number }) {
  const { t } = useI18n()
  const cat = useCategories()
  const [pick, setPick] = useState('')
  const cats = cat.sort(Array.from(new Set(items.map(i => i.category))))
  const chips = [
    { key: '', label: t('col.allCategories') },
    ...(cats.length > 1 ? cats.map(c => ({ key: c, label: cat.name(c) })) : []),
    ...(sold.length > 0 ? [{ key: SOLD, label: t('item.sold') }] : []),
  ]
  const shown = pick === SOLD ? sold : items.filter(i => !pick || i.category === pick)

  return (
    <>
      {chips.length > 1 && (
        <div className="chips" role="group" aria-label={t('col.category')}>
          {chips.map(c => (
            <button key={c.key} type="button" className={pick === c.key ? 'chip is-active' : 'chip'} aria-pressed={pick === c.key} onClick={() => setPick(c.key)}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? <Nothing title={t('empty.title')} text={t('empty.shelf')} /> : (
        <div className="grid grid-items">
          {(limit ? shown.slice(0, limit) : shown).map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      )}
    </>
  )
}
