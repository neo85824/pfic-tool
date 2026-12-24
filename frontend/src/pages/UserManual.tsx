import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { content, type Lang } from '../i18n/manual'
import Button from '../ui/Button'

/** A line of the manual, with what stands between ** and ** made strong. */
const withStrong = (body: string) =>
  body.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>)

export default function UserManual() {
  const nav = useNavigate()
  const [lang, setLang] = useState<Lang>('en')
  const t = content[lang]
  const contents = [...t.sections, t.faq]

  // A link to a section: the browser looks for it before the page is drawn, so go there once it is.
  useEffect(() => {
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [])

  return (
    <div className="manual" lang={lang === 'en' ? 'en' : 'zh-Hant'}>
      <header className="manual-head">
        <Button variant="quiet" onClick={() => nav(-1)}>{t.backLabel}</Button>
        <div>
          <h1 className="h2">{t.title}</h1>
          <p className="sub">{t.subtitle}</p>
        </div>
        <Button onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}>{t.toggleLabel}</Button>
      </header>

      <div className="manual-body">
        <aside>
          <p className="manual-toc">{t.tocLabel}</p>
          <nav aria-label={t.tocLabel}>
            {contents.map((s) => <a key={s.id} href={`#${s.id}`}>{s.heading}</a>)}
          </nav>
        </aside>

        <main>
          {t.sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2 className="h2">{s.heading}</h2>
              <div className="manual-text">{withStrong(s.body)}</div>
            </section>
          ))}

          <section id={t.faq.id}>
            <h2 className="h2">{t.faq.heading}</h2>
            {t.faq.items.map((item, i) => (
              <div key={i} className="manual-faq">
                <p><strong>Q: {item.q}</strong></p>
                <p>{item.a}</p>
              </div>
            ))}
          </section>

          <p className="sub manual-end">
            {lang === 'en'
              ? 'This manual does not constitute tax advice. Verify all figures with a qualified tax professional before filing.'
              : '本說明文件不構成稅務建議。申報前請與合格稅務專業人員確認所有數據。'}
          </p>
        </main>
      </div>
    </div>
  )
}
