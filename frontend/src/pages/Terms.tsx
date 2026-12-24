import { useI18n } from '../i18n'
import * as he from '../legal/terms.he'
import * as en from '../legal/terms.en'

// Address for privacy requests; set VITE_CONTACT_EMAIL on the static site.
const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim()

export default function Terms() {
  const { t, lang } = useI18n()
  const doc = lang === 'he' ? he : en
  return (
    <article className="terms">
      <h1>{t('terms.title')}</h1>
      <p className="muted small">{t('terms.updated', { date: doc.updated })}</p>
      {doc.sections.map(([title, lines]) => {
        // Paragraphs before the list, the list, then paragraphs after it.
        const items = lines.filter(l => l.startsWith('• '))
        const firstItem = items.length ? lines.indexOf(items[0]) : lines.length
        const before = lines.slice(0, firstItem)
        const after = lines.slice(firstItem).filter(l => !l.startsWith('• '))
        return (
          <section key={title}>
            <h2>{title}</h2>
            {before.map(p => <p key={p}>{p}</p>)}
            {items.length > 0 && <ul>{items.map(i => <li key={i}>{i.slice(2)}</li>)}</ul>}
            {after.map(p => <p key={p}>{p}</p>)}
          </section>
        )
      })}
      {CONTACT && (
        <section>
          <h2>{doc.contactLabel}</h2>
          <p><a href={`mailto:${CONTACT}`}><bdi dir="ltr">{CONTACT}</bdi></a></p>
        </section>
      )}
    </article>
  )
}
