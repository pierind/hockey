import type { ReactNode } from 'react'
import { HOSTED } from './db'
import { TeamHead } from './Team'

// Optional areas; Bibliothek, Trainings, Hilfe and Einstellungen are always shown.
const TEAM_ADMIN = ['games', 'team', 'season'] // not in the hosted planner
export const FEATURES = ([
  ['collections', 'Sammlungen', 'Eigene Übungssammlungen'],
  ['season', 'Saisonplan', 'Wochenplanung über die Saison'],
  ['games', 'Spiele', 'Spielplan und Matchvorbereitung'],
  ['team', 'Team-Verwaltung', 'Team-Seite mit Spieler/innen und Anwesenheit (AWK) im Training'],
  ['board', 'Taktiktafel', 'Freie Zeichenfläche'],
  ['dashboard', 'Auswertung', 'Statistiken zu Trainings und Erscheinungsformen'],
] as const).filter(([id]) => !HOSTED || !TEAM_ADMIN.includes(id))

// Switched-off features; a per-device preference, so it lives in localStorage (may be unavailable, e.g. private mode).
export function loadOff(): string[] {
  const always = HOSTED ? TEAM_ADMIN : []
  try { return [...JSON.parse(localStorage.getItem('hockey-off') ?? '[]'), ...always] } catch { return always }
}
export function saveOff(off: string[]) {
  try { localStorage.setItem('hockey-off', JSON.stringify(off)) } catch { /* not remembered */ }
}

export function Settings({ off, onChange, children, ...team }: { off: string[]; onChange: (off: string[]) => void; children?: ReactNode } & Parameters<typeof TeamHead>[0]) {
  return (
    <section>
      <h2>Einstellungen</h2>
      <p className="hint">Ausgeschaltete Bereiche werden nur ausgeblendet; ihre Daten bleiben erhalten{!HOSTED && ' und sind im Backup enthalten'}. Die Einstellung gilt für diesen Browser.</p>
      {!HOSTED && <>
      <div className="row">
        <button onClick={() => onChange(TEAM_ADMIN)}>Nur Trainingsplanung</button>
        <button onClick={() => onChange([])}>Alles einschalten</button>
      </div>
      <p className="hint">«Nur Trainingsplanung» blendet Spiele, Team-Verwaltung und Saisonplan aus.</p>
      </>}
      <fieldset className="card">
        <legend>Bereiche</legend>
        {FEATURES.map(([id, label, info]) => (
          <label key={id} className="check">
            <input type="checkbox" checked={!off.includes(id)} onChange={(e) => onChange(e.target.checked ? off.filter((x) => x !== id) : [...off, id])} />
            {' '}<b>{label}</b> <span className="hint">– {info}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="card">
        <legend>Teams</legend>
        <p className="hint">Trainings gehören zum Team, das oben rechts gewählt ist. Hier das gewählte Team umbenennen, einfärben oder weitere Teams anlegen.</p>
        <TeamHead {...team} />
      </fieldset>
      {children}
    </section>
  )
}
