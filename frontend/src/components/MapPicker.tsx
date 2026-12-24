import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useI18n } from '../i18n'
import { Field } from './Feedback'

export type Place = { address: string; lat: number | null; lng: number | null }

const ISRAEL: L.LatLngTuple = [31.8, 35.0]
const pin = L.divIcon({ className: 'map-pin', html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 28] })

// OpenStreetMap's free address lookup (Nominatim): one request per action, in the site language.
async function addressAt(lat: number, lng: number, lang: string): Promise<string> {
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}&accept-language=${lang}`)
  if (!r.ok) return ''
  const j = await r.json()
  const a = j.address ?? {}
  const street = [a.road, a.house_number].filter(Boolean).join(' ')
  return [street, a.city || a.town || a.village || a.suburb].filter(Boolean).join(', ') || j.display_name || ''
}

async function placeOf(address: string, lang: string): Promise<[number, number] | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=il&q=${encodeURIComponent(address)}&accept-language=${lang}`)
  if (!r.ok) return null
  const list: { lat: string; lon: string; address?: Record<string, string> }[] = await r.json()
  // "Herzl 10, Haifa" also matches Herzl streets elsewhere in the Haifa district: prefer the result in the city that was typed.
  const city = address.split(',').pop()?.trim() ?? ''
  const best = list.find(x => [x.address?.city, x.address?.town, x.address?.village].includes(city)) ?? list[0]
  return best ? [Number(best.lat), Number(best.lon)] : null
}

/** Address field plus a map: detect the owner's location, tap or drag to move the pin, or find a typed address. */
export function MapPicker({ value, onChange, label = true }: { value: Place; onChange: (p: Place) => void; label?: boolean }) {
  const { t, lang } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const marker = useRef<L.Marker | null>(null)
  const latest = useRef(value)
  latest.current = value
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')

  const moveTo = async (lat: number, lng: number, lookup: boolean) => {
    onChange({ ...latest.current, lat, lng })
    if (!lookup) return
    setBusy('address')
    try {
      const address = await addressAt(lat, lng, lang)
      if (address) onChange({ address, lat, lng })
    } catch {
      // the owner can type the address
    }
    setBusy('')
  }

  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, { zoomControl: true, attributionControl: true })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
    const v = latest.current
    m.setView(v.lat != null && v.lng != null ? [v.lat, v.lng] : ISRAEL, v.lat != null ? 16 : 7)
    m.on('click', e => moveTo(e.latlng.lat, e.latlng.lng, true))
    map.current = m
    return () => { m.remove(); map.current = null; marker.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the pin where the value says.
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (value.lat == null || value.lng == null) {
      marker.current?.remove()
      marker.current = null
      return
    }
    if (!marker.current) {
      marker.current = L.marker([value.lat, value.lng], { icon: pin, draggable: true }).addTo(m)
      marker.current.on('dragend', () => {
        const p = marker.current!.getLatLng()
        moveTo(p.lat, p.lng, true)
      })
    } else {
      marker.current.setLatLng([value.lat, value.lng])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.lat, value.lng])

  const detect = () => {
    setNote('')
    if (!navigator.geolocation) return setNote(t('place.noGeo'))
    setBusy('locate')
    navigator.geolocation.getCurrentPosition(
      p => {
        map.current?.setView([p.coords.latitude, p.coords.longitude], 17)
        void moveTo(p.coords.latitude, p.coords.longitude, true)
      },
      () => { setBusy(''); setNote(t('place.geoDenied')) },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const find = async () => {
    setNote('')
    if (!value.address.trim()) return
    setBusy('find')
    try {
      const p = await placeOf(value.address, lang)
      if (p) {
        map.current?.setView(p, 17)
        onChange({ ...latest.current, lat: p[0], lng: p[1] })
      } else setNote(t('place.notFound'))
    } catch {
      setNote(t('place.notFound'))
    }
    setBusy('')
  }

  return (
    <div className="place">
      {(() => {
        const row = (
          <div className="place-row">
            <input value={value.address} placeholder={t('place.addressHint')} aria-label={t('place.address')} onChange={e => onChange({ ...value, address: e.target.value })} />
            <button type="button" className="btn btn-sm btn-ghost" onClick={find} disabled={!!busy || !value.address.trim()}>{t('place.find')}</button>
          </div>
        )
        return label ? <Field label={t('place.address')}>{row}</Field> : row
      })()}
      <div className="place-map" ref={box} />
      <div className="place-row">
        <button type="button" className="btn btn-sm btn-ghost place-locate" onClick={detect} disabled={!!busy}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
          {busy === 'locate' || busy === 'address' ? t('place.locating') : t('place.useMine')}
        </button>
        {value.lat != null && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange({ ...value, lat: null, lng: null })}>{t('place.clearPin')}</button>
        )}
      </div>
      <p className="muted small">{note || t('place.tapHint')}</p>
    </div>
  )
}

/** Read-only map of a sale's place with a navigation link. */
export function SaleMap({ lat, lng, address }: { lat: number; lng: number; address: string }) {
  const { t } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, { scrollWheelZoom: false, dragging: !L.Browser.mobile }).setView([lat, lng], 16)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m)
    L.marker([lat, lng], { icon: pin }).addTo(m)
    return () => { m.remove() }
  }, [lat, lng])
  return (
    <div className="sale-place">
      {address && <p className="sale-address">{address}</p>}
      <div className="place-map place-map-sm" ref={box} />
      <div className="place-row">
        <a className="btn btn-sm" href={`https://waze.com/ul?ll=${lat},${lng}&navigate=yes`} target="_blank" rel="noopener">Waze</a>
        <a className="btn btn-sm btn-ghost" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`} target="_blank" rel="noopener">Google Maps</a>
      </div>
    </div>
  )
}
