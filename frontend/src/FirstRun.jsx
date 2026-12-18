import { Icon } from './icons.jsx'
import { LANGS } from './strings.js'

/**
 * One screen on first open: a safety notice and why the app needs the location.
 * The browser's location prompt only appears after "Got it".
 * @param {{ t: object, lang: string, onLang: (l: string) => void, onDone: () => void, onLater: () => void }} props
 */
export default function FirstRun({ t, lang, onLang, onDone, onLater }) {
  return (
    <div className="first-run" role="dialog" aria-modal="true" aria-labelledby="first-run-title">
      <div className="first-run-card">
        <div className="first-run-top">
          <span className="brand"><Icon name="kite" /> {t.appName}</span>
          <span className="lang-switch" role="group" aria-label="Language">
            {LANGS.map((l) => (
              <button key={l.id} className={lang === l.id ? 'on' : ''} onClick={() => onLang(l.id)}>{l.label}</button>
            ))}
          </span>
        </div>
        <p className="tagline">{t.tagline}</p>
        <h1 id="first-run-title">{t.introTitle}</h1>
        <ul>
          <li><Icon name="string" /> {t.introReports}</li>
          <li><Icon name="ride" /> {t.introPhone}</li>
          <li><Icon name="locate" /> {t.introLocation}</li>
        </ul>
        <button className="ride-btn" onClick={onDone}>{t.introOk}</button>
        <button className="not-now" onClick={onLater}>{t.notNow}</button>
      </div>
    </div>
  )
}
