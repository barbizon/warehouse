import { useState } from 'react'
import { api, API_ORIGIN, errMsg } from '../../api'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'

const GROUPS = ['accounts', 'warehouses', 'sales', 'items', 'photos', 'questions', 'requests', 'settings'] as const
type Group = (typeof GROUPS)[number]
type Counts = Partial<Record<Group, { total: number; restored: number; skipped: number }>>

export default function BackupTab() {
  const { t } = useI18n()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [photos, setPhotos] = useState<{ url: string; count: number }>()
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<Counts>()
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

  const exportAll = () => run('export', async () => {
    const url = URL.createObjectURL(await api.download('/platform/backup'))
    const a = document.createElement('a')
    a.href = url
    a.download = `warehouse-backup-${new Date().toISOString().slice(0, 10)}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  })

  const send = (chosen: File, fields: Record<string, string>) => {
    const form = new FormData()
    form.append('file', chosen)
    for (const [k, v] of Object.entries(fields)) form.append(k, v)
    return api.post<Counts>('/platform/backup', undefined, { form })
  }

  const look = (chosen: File) => run('look', async () => {
    const counts = await send(chosen, { dry: '1' })
    setFile(chosen)
    setPreview(counts)
    setPicked(GROUPS.filter(g => counts[g]?.total))
  })

  const restore = (groups: Group[], overwrite: boolean) => run('restore', async () => {
    const counts = await send(file!, { groups: groups.join(','), replace: overwrite ? '1' : '' })
    setDone(counts)
    setConfirming(false)
    setPreview(await send(file!, { dry: '1' }))
  })

  const name = (g: Group) => t(`backup.group.${g}` as Key)

  return (
    <>
      {error && <p className="msg msg-error">{error}</p>}

      <section className="panel form">
        <h2>{t('backup.full')}</h2>
        <p className="muted">{t('backup.fullHint')}</p>
        <button type="button" className="btn btn-primary" disabled={!!busy} onClick={exportAll}>{busy === 'export' ? t('backup.working') : t('backup.download')}</button>
      </section>

      <section className="panel form">
        <h2>{t('backup.photos')}</h2>
        <p className="muted">{t('backup.photosHint')}</p>
        <button type="button" className="btn" disabled={!!busy} onClick={() => run('photos', async () => setPhotos(await api.post('/platform/backup/photos-link')))}>{busy === 'photos' ? t('backup.working') : t('backup.photosMake')}</button>
        {photos && (
          <>
            <a href={API_ORIGIN + photos.url} download>{t('backup.photosGet', { count: photos.count })}</a>
            <p className="muted">{t('backup.linkLife')}</p>
          </>
        )}
      </section>

      <section className="panel form">
        <h2>{t('backup.restore')}</h2>
        <label className="field">
          <span>{t('backup.choose')}</span>
          <input type="file" accept=".zip" disabled={!!busy} onChange={e => { const chosen = e.target.files?.[0]; setPreview(undefined); setDone(undefined); setConfirming(false); if (chosen) look(chosen) }} />
        </label>
        {busy === 'look' && <p className="muted">{t('backup.working')}</p>}
        {preview && (
          <>
            {done && (
              <p className="msg msg-ok">
                {t('backup.done')} {GROUPS.filter(g => done[g]?.total).map(g => `${name(g)}: ${done[g]!.restored}${done[g]!.skipped ? ` (${t('backup.skipped', { count: done[g]!.skipped })})` : ''}`).join(' · ')}
              </p>
            )}
            {confirming ? (
              <>
                <p className="msg msg-error">{t('backup.confirm')}</p>
                <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => restore(GROUPS.filter(g => preview[g]), true)}>{busy === 'restore' ? t('backup.working') : t('backup.confirmYes')}</button>
                <button type="button" className="btn" disabled={!!busy} onClick={() => setConfirming(false)}>{t('backup.cancel')}</button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => setConfirming(true)}>{t('backup.restoreAll')}</button>
            )}
            <fieldset className="checks">
              <legend>{t('backup.byType')}</legend>
              {GROUPS.filter(g => preview[g]?.total).map(g => (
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
            <button type="button" className="btn" disabled={!!busy || !picked.length} onClick={() => restore(picked, replace)}>{t('backup.restoreTicked')}</button>
          </>
        )}
      </section>
    </>
  )
}
