import { useI18n } from '../i18n'
import { WarehouseLogo } from './WarehouseLogo'

type Opt = { id: string; name: string; active: boolean; logo_url?: string }

/** The current warehouse as a card (logo, name); with more than one, tapping it opens the phone's own picker. */
export function WarehousePicker({ list, value, onChange }: { list: Opt[]; value: string; onChange?: (id: string) => void }) {
  const { t } = useI18n()
  const cur = list.find(w => w.id === value) ?? list[0]
  if (!cur) return null
  const many = list.length > 1 && !!onChange
  return (
    <label className={many ? 'wh-picker' : 'wh-picker is-static'}>
      <WarehouseLogo url={cur.logo_url} className="is-sm" />
      <span className="wh-picker-text">
        <strong><bdi>{cur.name}</bdi>{!cur.active && <span className="wh-picker-off"> {t('common.inactive')}</span>}</strong>
      </span>
      {many && (
        <>
          <svg className="wh-picker-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          <select value={cur.id} onChange={e => onChange!(e.target.value)} aria-label={t('common.warehouse')}>
            {list.map(w => <option key={w.id} value={w.id}>{w.name}{w.active ? '' : ` ${t('common.inactive')}`}</option>)}
          </select>
        </>
      )}
    </label>
  )
}
