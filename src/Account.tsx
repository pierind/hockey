import { useState } from 'react'
import type { Cloud } from './cloud'
import { accountOf, shortName, validateDb } from './model'
import type { Change } from './model'
import type { TeamInfo } from './types'

// Einstellungen of the hosted planner: central libraries, sharing the active team, the account.
export function CloudSettings({ cloud, team, change }: { cloud: Cloud; team: TeamInfo; change: Change }) {
  const [status, setStatus] = useState('')
  const mine = team.owner === cloud.account
  const members = team.members ?? []
  const setMembers = (list: string[]) => change((db) => ({ ...db, teams: (db.teams ?? []).map((t) => (t.id === team.id ? { ...t, members: list } : t)) })).catch(() => {})
  const attempt = (work: Promise<unknown>, done: string) => work.then(() => setStatus(done), (e: Error) => setStatus(`Fehlgeschlagen: ${e.message}`))

  return (
    <>
      <fieldset className="card">
        <legend>Team teilen</legend>
        <p className="hint">Eingeladene Coaches sehen und bearbeiten alle Trainings von «{team.name}». Die Bibliothek bleibt persönlich.</p>
        <ul>
          {members.map((m) => (
            <li key={m}>{mine ? m : shortName(m)}{m === team.owner && ' (Besitzer/in)'}{' '}
              {mine && m !== team.owner && <button className="ghost danger" aria-label={`${m} entfernen`} onClick={() => setMembers(members.filter((x) => x !== m))}>Entfernen</button>}
            </li>
          ))}
        </ul>
        {mine ? (
          <form className="row" onSubmit={(e) => {
            e.preventDefault()
            const name = accountOf(String(new FormData(e.currentTarget).get('name')))
            if (!members.includes(name)) setMembers([...members, name])
            e.currentTarget.reset()
          }}>
            <input name="name" required pattern="\s*[A-Za-z0-9._+\-]+(@[A-Za-z0-9.\-]+)?\s*" aria-label="E-Mail oder Kontoname des Coaches" placeholder="E-Mail oder Kontoname" autoCapitalize="none" />
            <button className="primary">Einladen</button>
          </form>
        ) : <button className="ghost danger" onClick={() => confirm(`«${team.name}» verlassen?`) && setMembers(members.filter((m) => m !== cloud.account))}>Team verlassen</button>}
      </fieldset>
      <fieldset className="card">
        <legend>Zentrale Bibliotheken</legend>
        <p className="hint">Eingeschaltete Bibliotheken erscheinen in deiner Bibliothek. Wird eine ihrer Übungen bearbeitet, entsteht eine eigene Kopie.</p>
        {cloud.libraries.length === 0 && <p className="empty">Noch keine vorhanden.</p>}
        {cloud.libraries.map((l) => (
          <div key={l.id} className="row">
            <label className="check">
              <input type="checkbox" checked={cloud.selected().includes(l.id)} onChange={(e) => cloud.setLibrary(l.id, e.target.checked)} /> <b>{l.name}</b> <span className="hint">– {l.count} Übungen</span>
            </label>
            {cloud.admin && <button className="ghost danger" aria-label={`${l.name} entfernen`} onClick={() =>
              confirm(`Bibliothek «${l.name}» für alle entfernen?`) && attempt(cloud.removeLibrary(l.id), 'Entfernt.')}>Entfernen</button>}
          </div>
        ))}
        {cloud.admin && (
          <label className="field">Bibliothek hochladen oder ersetzen (JSON) <input type="file" accept=".json" multiple onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            attempt((async () => {
              for (const f of files) {
                const db = validateDb(JSON.parse(await f.text()))
                setStatus(`${f.name} wird hochgeladen…`)
                await cloud.upload(f.name.replace(/\.json$/, '').replace(/[^\w-]/g, '-'), db.collections[0]?.name ?? f.name, db.drills)
              }
            })(), 'Hochgeladen.')
          }} /></label>
        )}
      </fieldset>
      <fieldset className="card">
        <legend>Konto «{cloud.account}»</legend>
        <form className="row" onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          const data = new FormData(form)
          attempt(cloud.changePassword(String(data.get('old')), String(data.get('next'))).then(() => form.reset()), 'Passwort geändert.')
        }}>
          <input type="password" name="old" required autoComplete="current-password" aria-label="Bisheriges Passwort" placeholder="Bisheriges Passwort" />
          <input type="password" name="next" required minLength={8} autoComplete="new-password" aria-label="Neues Passwort" placeholder="Neues Passwort" title="Mindestens 8 Zeichen" />
          <button>Passwort ändern</button>
        </form>
        <p><button className="link" onClick={() => cloud.logout()}>Abmelden</button></p>
      </fieldset>
      <p role="status" className="status">{status}</p>
    </>
  )
}
