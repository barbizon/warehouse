import { useI18n } from '../i18n'

const ICONS = {
  rescue: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.5" /><path d="M15.5 14.2A5 5 0 0 1 21 19" /></svg>,
  story: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>,
  local: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>,
}

// Who we are: a short, calm page about what is sold here and by whom.
export default function About() {
  const { t } = useI18n()
  const values = [
    { icon: ICONS.rescue, title: t('about.v1'), text: t('about.v1Text') },
    { icon: ICONS.story, title: t('about.v2'), text: t('about.v2Text') },
    { icon: ICONS.local, title: t('about.v3'), text: t('about.v3Text') },
  ]
  return (
    <div className="about">
      <header className="about-hero">
        <p className="about-kicker">{t('about.kicker')}</p>
        <h1>{t('about.title')}</h1>
        <p className="about-lede">{t('about.lede')}</p>
      </header>

      <section className="about-values" aria-label={t('about.valuesAria')}>
        {values.map(v => (
          <article key={v.title} className="about-value">
            <span className="about-ic">{v.icon}</span>
            <h2>{v.title}</h2>
            <p>{v.text}</p>
          </article>
        ))}
      </section>

      <div className="about-cta">
        <a className="btn" href="#/">{t('about.cta')}</a>
      </div>
    </div>
  )
}
