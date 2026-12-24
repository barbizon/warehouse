import { useI18n } from '../i18n'

const ICONS = {
  rescue: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 21h18" /><path d="M5 21V8l7-5 7 5v13" /><path d="M9 21v-6h6v6" /></svg>,
  story: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>,
  local: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></svg>,
}

// Who we are: what the warehouses do and how the site works, on one calm page.
export default function About() {
  const { t } = useI18n()
  const values = [
    { icon: ICONS.rescue, title: t('about.v1'), text: t('about.v1Text') },
    { icon: ICONS.story, title: t('about.v2'), text: t('about.v2Text') },
    { icon: ICONS.local, title: t('about.v3'), text: t('about.v3Text') },
  ]
  const steps = [t('about.s1'), t('about.s2'), t('about.s3')]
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

      <section className="about-how" aria-labelledby="about-how-h">
        <h2 id="about-how-h">{t('about.how')}</h2>
        <ol>
          {steps.map((s, i) => <li key={i}><span className="about-n">{i + 1}</span><span>{s}</span></li>)}
        </ol>
      </section>

      <div className="about-cta">
        <a className="btn" href="#/">{t('about.cta')}</a>
      </div>
    </div>
  )
}
