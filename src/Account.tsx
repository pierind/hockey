import { useState } from 'react'
import type { Cloud, Trash } from './cloud'
import { accountOf, shortName, validateDb } from './model'
import type { Change } from './model'
import type { TeamInfo } from './types'

// e.g. «Team U13 mit 4 Trainings» or the names of deleted trainings.
function trashLabel(items: Trash[]) {
  const team = items.filter((t) => !t.path.includes('/trainings/')).map((t) => t.name)
  const trainings = items.filter((t) => t.path.includes('/trainings/')).map((t) => t.name)
  return team.length ? `Team «${team.join(', ')}» mit ${trainings.length} Trainings` : `Training «${trainings.join(', ')}»`
}

// Einstellungen of the hosted planner: central libraries, sharing the active team, the account.
export function CloudSettings({ cloud, team, change }: { cloud: Cloud; team: TeamInfo; change: Change }) {
  const [status, setStatus] = useState('')
  const mine = team.owner === cloud.account
  const members = team.members ?? []
  const setTeam = (patch: Partial<TeamInfo>) => change((db) => ({ ...db, teams: (db.teams ?? []).map((t) => (t.id === team.id ? { ...t, ...patch } : t)) })).catch(() => {})
  const setMembers = (list: string[]) => setTeam({ members: list })
  const attempt = (work: Promise<unknown>, done: string) => work.then(() => setStatus(done), (e: Error) => setStatus(`Fehlgeschlagen: ${e.message}`))

  return (
    <>
      <fieldset className="card">
        <legend>Team teilen</legend>
        <p className="hint">Eingeladene Coaches sehen und bearbeiten alle Trainings von «{team.name}». Die Bibliothek bleibt persönlich.</p>
        <ul>
          {members.map((m) => (
            <li key={m}>{mine ? m : shortName(m)}{m === team.owner && ' (Besitzer/in)'}{' '}
              {mine && m !== team.owner && <>
                <button className="ghost" aria-label={`Team an ${m} übertragen`} onClick={() =>
                  confirm(`«${team.name}» an ${m} übertragen? Nur ${m} kann das Team danach verwalten, löschen oder zurückgeben. Du bleibst Mitglied. Stimmt der Kontoname nicht, kann nur noch admin helfen.`) && setTeam({ owner: m })}>Besitz übertragen</button>
                <button className="ghost danger" aria-label={`${m} entfernen`} onClick={() => setMembers(members.filter((x) => x !== m))}>Entfernen</button>
              </>}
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
      {cloud.admin && (
        <fieldset className="card">
          <legend>Alle Teams</legend>
          <p className="hint">Nur für admin. «Übernehmen» macht dich zur Besitzerin oder zum Besitzer; danach das Team oben rechts wählen und unter «Team teilen» verwalten oder weitergeben.</p>
          <ul>
            {cloud.allTeams.map((t) => (
              <li key={t.id}><b>{t.name}</b> <span className="hint">– gehört {t.owner}, {t.members?.length} Mitglieder</span>{' '}
                {t.owner !== cloud.account && <button className="ghost" aria-label={`${t.name} von ${t.owner} übernehmen`} onClick={() =>
                  confirm(`«${t.name}» von ${t.owner} übernehmen? ${t.owner} bleibt Mitglied.`) && attempt(cloud.takeOver(t), `«${t.name}» übernommen.`)}>Übernehmen</button>}
              </li>
            ))}
          </ul>
          <h3>Gelöscht</h3>
          {cloud.trash.length === 0 && <p className="empty">Nichts gelöscht.</p>}
          <ul>
            {[...new Set(cloud.trash.map((t) => t.group))].map((group) => [group, cloud.trash.filter((t) => t.group === group)] as const).map(([group, items]) => (
              <li key={group}>{trashLabel(items)} <span className="hint">– von {items[0].by}, {new Date(items[0].at).toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })}</span>{' '}
                <button className="ghost" aria-label={`${trashLabel(items)} wiederherstellen`} onClick={() => attempt(cloud.restore(group), 'Wiederhergestellt.')}>Wiederherstellen</button>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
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
