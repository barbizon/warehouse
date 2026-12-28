import { useState } from 'react'
import { api, API_ORIGIN, errMsg } from '../../api'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'

const GROUPS = ['accounts', 'warehouses', 'sales', 'items', 'photos', 'questions', 'requests', 'settings'] as const
type Group = (typeof GROUPS)[number]
const PARTS = ['data', 'photos'] as const
type Part = (typeof PARTS)[number]
type Counts = Partial<Record<Group, { total: number; restored: number; skipped: number }>>

export default function BackupTab() {
  const { t } = useI18n()
  const [step, setStep] = useState<'backup' | 'restore'>('backup')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [want, setWant] = useState({ data: true, photos: true })
  const [files, setFiles] = useState<Partial<Record<Part, File>>>({})
  const [previews, setPreviews] = useState<Partial<Record<Part, Counts>>>({})
  const [picked, setPicked] = useState<Group[]>([])
  const [replace, setReplace] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState<Counts>()

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setBusy('')
    }
  }

  const download = () => run('download', async () => {
    if (want.data) {
      // Photos have their own zip, so the data file leaves them out.
      const url = URL.createObjectURL(await api.download('/platform/backup?photos=0'))
      const a = document.createElement('a')
      a.href = url
      a.download = `warehouse-data-${new Date().toISOString().slice(0, 10)}.zip`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    }
    if (want.photos) {
      // The browser downloads from a short-lived address, so a large zip is not held in the page.
      const { url } = await api.post<{ url: string }>('/platform/backup/photos-link')
      window.location.assign(API_ORIGIN + url)
    }
  })

  const send = (chosen: File, fields: Record<string, string>) => {
    const form = new FormData()
    form.append('file', chosen)
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    return api.post<Counts>('/platform/backup', undefined, { form })
  }

  const look = (part: Part, chosen: File) => run(part, async () => {
    setDone(undefined)
    setConfirming(false)
    setFiles(f => ({ ...f, [part]: undefined }))
    setPreviews(p => ({ ...p, [part]: undefined }))
    const counts = await send(chosen, { dry: '1' })
    setFiles(f => ({ ...f, [part]: chosen }))
    setPreviews(p => ({ ...p, [part]: counts }))
    setPicked(old => [...new Set([...old, ...GROUPS.filter(g => counts[g]?.total)])])
  })

  const merged = (all: Partial<Record<Part, Counts>>) => {
    const out: Counts = {}
    for (const counts of Object.values(all)) {
      for (const g of GROUPS) {
        const c = counts?.[g]
        if (!c) continue
        const sum = out[g] ?? { total: 0, restored: 0, skipped: 0 }
        out[g] = { total: sum.total + c.total, restored: sum.restored + c.restored, skipped: sum.skipped + c.skipped }
      }
    }
    return out
  }

  const restore = (groups: Group[], overwrite: boolean) => run('restore', async () => {
    const results: Partial<Record<Part, Counts>> = {}
    const after: Partial<Record<Part, Counts>> = {}
    for (const part of PARTS) {
      const chosen = files[part]
      // A file is only sent when something ticked is in it.
      const wanted = groups.filter(g => previews[part]?.[g]?.total)
      if (!chosen) continue
      if (wanted.length) results[part] = await send(chosen, { groups: wanted.join(','), replace: overwrite ? '1' : '' })
      after[part] = await send(chosen, { dry: '1' })
    }
    setDone(merged(results))
    setPreviews(after)
    setConfirming(false)
  })

  const name = (g: Group) => t(`backup.group.${g}` as Key)
  const preview = merged(previews)
  const found = GROUPS.filter(g => preview[g]?.total)

  return (
    <>
      <div className="seg" role="group">
        {(['backup', 'restore'] as const).map(x => (
          <button key={x} type="button" aria-pressed={step === x} className={step === x ? 'is-active' : ''} onClick={() => { setStep(x); setError('') }}>{t(`backup.step.${x}`)}</button>
        ))}
      </div>
      {error && <p className="msg msg-error">{error}</p>}

      {step === 'backup' && (
        <section className="panel form backup">
          <p className="muted">{t('backup.hint')}</p>
          <div className="checks">
            {PARTS.map(part => (
              <label key={part} className="check">
                <input type="checkbox" checked={want[part]} onChange={e => setWant({ ...want, [part]: e.target.checked })} />
                <span>{t(`backup.part.${part}`)}</span>
              </label>
            ))}
          </div>
          <button type="button" className="btn" disabled={!!busy || (!want.data && !want.photos)} onClick={download}>{busy === 'download' ? t('backup.working') : t('backup.download')}</button>
        </section>
      )}

      {step === 'restore' && (
        <section className="panel form backup">
          <p className="muted">{t('backup.restoreHint')}</p>
          {PARTS.map(part => (
            <div key={part} className="field">
              <span className="field-label">{t(`backup.part.${part}`)}</span>
              <div className="row">
                <label className="btn btn-sm btn-ghost file-btn" aria-disabled={!!busy}>
                  <input type="file" accept=".zip" className="sr-only" disabled={!!busy} onChange={e => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) look(part, chosen) }} />
                  {busy === part ? t('backup.working') : t('backup.browse')}
                </label>
                {files[part] && <span className="muted">{files[part]!.name}</span>}
              </div>
            </div>
          ))}
          {done && (
            <p className="msg msg-ok">
              {t('backup.done')} {GROUPS.filter(g => done[g]?.total).map(g => `${name(g)}: ${done[g]!.restored}${done[g]!.skipped ? ` (${t('backup.skipped', { count: done[g]!.skipped })})` : ''}`).join(' · ')}
            </p>
          )}
          {found.length > 0 && (
            <>
              <fieldset className="checks">
                <legend>{t('backup.byType')}</legend>
                {found.map(g => (
                  <label key={g} className="check">
                    <input type="checkbox" checked={picked.includes(g)} onChange={e => setPicked(e.target.checked ? [...picked, g] : picked.filter(x => x !== g))} />
                    <span>{name(g)} {preview[g]!.total}{preview[g]!.restored + preview[g]!.skipped > 0 && <small className="muted"> {t('backup.missing', { count: preview[g]!.restored + preview[g]!.skipped })}</small>}</span>
                  </label>
                ))}
              </fieldset>
              <label className="check">
                <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
                <span>{t('backup.replace')}</span>
              </label>
              <button type="button" className="btn" disabled={!!busy || !found.some(g => picked.includes(g))} onClick={() => restore(found.filter(g => picked.includes(g)), replace)}>{busy === 'restore' ? t('backup.working') : t('backup.restoreTicked')}</button>
              {confirming ? (
                <>
                  <p className="msg msg-error">{t('backup.confirm')}</p>
                  <button type="button" className="btn" disabled={!!busy} onClick={() => restore(found, true)}>{t('backup.confirmYes')}</button>
                  <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => setConfirming(false)}>{t('backup.cancel')}</button>
                </>
              ) : (
                <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => setConfirming(true)}>{t('backup.restoreAll')}</button>
              )}
            </>
          )}
        </section>
      )}
    </>
  )
}
