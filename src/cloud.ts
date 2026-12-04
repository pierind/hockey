// Accounts and cloud storage of the hosted planner (docs/roadmap.md, Plan S). Only the hosted build loads this file.
// Every record is its own Firestore document; Firestore keeps an offline copy and sends changes when there is a connection.
import { initializeApp } from 'firebase/app'
import { EmailAuthProvider, getAuth, onAuthStateChanged, reauthenticateWithCredential, signInWithEmailAndPassword, signOut, updatePassword } from 'firebase/auth'
import { collection, deleteDoc, doc, getDocsFromServer, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, query, setDoc, where, writeBatch } from 'firebase/firestore'
import type { CollectionReference, Query, QueryDocumentSnapshot } from 'firebase/firestore'
import { load, remove, store } from './db'
import { accountOf, migrateDrill, migrateDrills, newTeam, validateDb } from './model'
import { uid } from './scene'
import type { Db, Drill, Session, TeamInfo } from './types'

const app = initializeApp({ apiKey: import.meta.env.VITE_FIREBASE_API_KEY, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID })
const auth = getAuth(app)
const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })

// Firebase accounts need an e-mail address; example.com is reserved, so nobody receives mail there.
const email = (account: string) => (account.includes('@') ? account : `${account}@example.com`)
export const onAccount = (fn: (name: string | null) => void) => onAuthStateChanged(auth, (u) => fn(u?.email ? accountOf(u.email) : null))
export const login = (name: string, password: string) => signInWithEmailAndPassword(auth, email(accountOf(name)), password)

export type Library = { id: string; name: string; count: number; version: string; parts: number }
// A deleted team or training. Everything deleted in one step has the same group and is restored together.
export type Trash = { id: string; group: string; path: string; name: string; json: string; by: string; at: string }
const MAX_BYTES = 1_000_000 // a Firestore document holds 1 MiB
const bytes = (s: string) => new TextEncoder().encode(s).length
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const KINDS = ['teams', 'drills', 'collections', 'sessions'] as const

export function connect(account: string, onDb: (db: Db) => void, onStatus: (text: string) => void) {
  const own = `users/${account}/records`
  // Trainings live in their (first) team; everything else is personal. Ids from backups may contain slashes.
  const pathOf = (kind: (typeof KINDS)[number], x: { id: string; teams?: string[] }) =>
    kind === 'teams' ? `teams/${x.id}`
      : kind === 'sessions' && x.teams?.length ? `teams/${x.teams[0]}/trainings/${encodeURIComponent(x.id)}`
      : `${own}/${kind}-${encodeURIComponent(x.id)}`
  const kindOf = (path: string) => (path.startsWith(own) ? path.slice(own.length + 1).split('-')[0] : path.includes('/trainings/') ? 'sessions' : 'teams')

  const values = new Map<string, unknown>() // what the app shows, by document path; null = central library drill deleted by this coach
  const seen = new Map<string, unknown>() // latest content known to Firestore
  const busy = new Map<string, number>() // writes under way; until they finish, the app's own version counts
  // Trainings are shared: a change names the version it builds on (base), and the server refuses it if that is no longer the current one.
  const revs = new Map<string, string>() // version of each training as last received
  const sent = new Map<string, string>() // version being written
  const unsent = new Map<string, Session>() // own changes the server has not accepted yet, also from before a restart
  const loaded = new Map<string, { version: string; drills: Drill[] }>()
  const loading = new Set<string>()
  const trainings = new Map<string, () => void>() // running listeners by team id
  const first = new Set<string>() // listeners that delivered their first result
  let closed = false
  let online = false // the server has confirmed the list of teams
  let refused = false // creating the first team failed; not tried again until reload
  let firstTeam = `start-${account}`
  let dirty = true // something to show since the last onDb

  const list = <T,>(kind: string) => [...values].filter(([p, v]) => v && kindOf(p) === kind).map(([, v]) => v as T)
  const selected = () => (values.get(`${own}/libraries`) ?? []) as string[]
  const central = () => cloud.libraries.filter((l) => selected().includes(l.id)).flatMap((l) => loaded.get(l.id)?.drills ?? [])

  function emit() {
    const teams = list<TeamInfo>('teams').sort((a, b) => a.name.localeCompare(b.name))
    if (!dirty || closed || !first.has('records') || !first.has('teams') || !teams.length) return
    dirty = false
    const drills = list<Drill>('drills').sort((a, b) => a.title.localeCompare(b.title))
    const collections = list<Db['collections'][number]>('collections').sort((a, b) => a.name.localeCompare(b.name))
    onDb({ version: 1, drills: [...drills, ...central().filter((d) => !values.has(pathOf('drills', d)))], collections, sessions: list<Session>('sessions'), players: [], plans: [], games: [], teams })
  }

  function apply(path: string) {
    if (busy.has(path) || same(seen.get(path), values.get(path))) return
    dirty = true
    if (seen.has(path)) values.set(path, seen.get(path))
    else values.delete(path)
  }
  // Deletes a team or training and puts a copy in the trash, both or neither.
  function discard(path: string, old: unknown, group: string) {
    const batch = writeBatch(fs)
    batch.set(doc(fs, `trash/${uid()}`), { group, path, name: (old as Session).title ?? (old as TeamInfo).name ?? '', json: JSON.stringify(old), by: account, at: new Date().toISOString() })
    batch.delete(doc(fs, path))
    return batch.commit()
  }
  function write(path: string, value: unknown, group?: string) {
    const old = values.get(path)
    dirty = true
    if (value === undefined) { values.delete(path); seen.delete(path) }
    else { values.set(path, value); seen.set(path, value) }
    busy.set(path, (busy.get(path) ?? 0) + 1)
    const { id: _, ...team } = (value ?? {}) as TeamInfo
    const json = JSON.stringify(value) // JSON text: Firestore has no nested lists
    const base = sent.get(path) ?? revs.get(path) ?? ''
    const rev = uid()
    if (path.includes('/trainings/')) sent.set(path, rev)
    const data = kindOf(path) === 'teams' ? team : path.includes('/trainings/') ? { json, rev, base } : { json }
    return (value === undefined ? (group ? discard(path, old, group) : deleteDoc(doc(fs, path))) : setDoc(doc(fs, path), data)).finally(() => {
      busy.set(path, busy.get(path)! - 1)
      if (busy.get(path)) return
      busy.delete(path)
      sent.delete(path)
      apply(path)
      checkTeams()
      emit()
    })
  }

  function decode(path: string, data: Record<string, unknown>): unknown {
    if (kindOf(path) === 'teams') return { ...data, id: path.split('/')[1] }
    const value = JSON.parse(data.json as string)
    if (!path.includes('/trainings/')) return value && kindOf(path) === 'drills' ? migrateDrill(value) : value
    // Written by other coaches, so checked like an imported file.
    const team = path.split('/')[1]
    const teams = [team, ...((value.teams ?? []) as string[]).filter((t) => t !== team)]
    return migrateDrills(validateDb({ version: 1, drills: [], collections: [], sessions: [{ ...value, teams, attendance: undefined }], teams: teams.map((id) => ({ id, name: '', color: '' })) })).sessions[0]
  }
  // A refused change (someone else changed the training first) is replaced by the server's version; ours is kept as a copy.
  function keepRefused(path: string, d: QueryDocumentSnapshot, removed: boolean) {
    const mine = unsent.get(path)
    const rev = revs.get(path)
    unsent.delete(path)
    if (removed) return
    revs.set(path, d.data().rev ?? '')
    if (d.metadata.hasPendingWrites) unsent.set(path, seen.get(path) as Session)
    else if (mine && d.data().base !== rev && !same(mine, seen.get(path))) {
      const copy = { ...mine, id: rev || uid(), title: `${mine.title} (Kopie)` } // fixed id: two open tabs make one copy
      write(pathOf('sessions', copy), copy).then(() => onStatus(`«${mine.title}» wurde inzwischen von jemand anderem geändert. Deine Version ist als Kopie gespeichert.`), fail)
    }
  }
  const listen = (q: Query | CollectionReference, name: string, after: (fromCache: boolean) => void, failed: (e: Error) => void) =>
    onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      for (const c of snap.docChanges({ includeMetadataChanges: true })) {
        const path = c.doc.ref.path
        try {
          if (c.type === 'removed') seen.delete(path)
          else seen.set(path, decode(path, c.doc.data()))
          if (path.includes('/trainings/')) keepRefused(path, c.doc, c.type === 'removed')
          apply(path)
        } catch (e) { console.warn(`${path} übersprungen:`, e) }
      }
      first.add(name)
      after(snap.metadata.fromCache)
      emit()
    }, failed)
  const fail = (e: Error) => { if (!closed) onStatus(`Keine Verbindung zu den Daten: ${e.message}`) }

  // One listener per team. A team just created here is unknown to the server for a moment, so a refused one is tried again.
  function watchTrainings() {
    const ids = closed ? [] : list<TeamInfo>('teams').map((t) => t.id)
    for (const [id, stop] of trainings) {
      if (ids.includes(id)) continue
      stop()
      trainings.delete(id)
      dirty = true
      for (const m of [values, seen, unsent]) for (const p of [...m.keys()]) if (p.startsWith(`teams/${id}/trainings/`)) m.delete(p)
    }
    for (const id of ids) {
      if (!trainings.has(id)) trainings.set(id, listen(collection(fs, `teams/${id}/trainings`), 'trainings', () => {}, () => {
        trainings.delete(id)
        setTimeout(watchTrainings, 2000)
      }))
    }
  }

  // Every account has a team. Only created once the server says there is none; the fixed id avoids doubles from two devices.
  function checkTeams() {
    if (!closed && online && !refused && !list('teams').length) {
      const id = firstTeam
      write(`teams/${id}`, { ...newTeam([], 'Mein Team'), id, owner: account, members: [account] }).catch((e) => {
        if (id !== `start-${account}`) { refused = true; return fail(e) }
        // The old first team now belongs to another coach: start with a new one.
        if (firstTeam === id) firstTeam = uid()
        for (const m of [values, seen]) m.delete(`teams/${id}`)
        checkTeams()
      })
    }
    watchTrainings()
  }

  async function fetchLibrary(lib: Library) {
    const parts = (await getDocsFromServer(query(collection(fs, `libraries/${lib.id}/parts`), where('version', '==', lib.version)))).docs
    if (parts.length !== lib.parts) throw new Error('unvollständig')
    return { version: lib.version, drills: parts.flatMap((p) => JSON.parse(p.data().json) as Drill[]).map(migrateDrill) }
  }
  // Central libraries are kept on the device and only downloaded again when a new version was uploaded.
  async function loadLibraries() {
    for (const lib of cloud.libraries.filter((l) => selected().includes(l.id) && loaded.get(l.id)?.version !== l.version && !loading.has(l.id))) {
      loading.add(lib.id)
      const key = `library-${lib.id}`
      const kept = await load<{ version: string; drills: Drill[] }>(key).catch(() => undefined)
      try {
        if (kept?.version !== lib.version) onStatus(`Bibliothek «${lib.name}» wird geladen…`)
        const next = kept?.version === lib.version ? kept : await fetchLibrary(lib)
        loaded.set(lib.id, next)
        if (next !== kept) {
          onStatus(`Bibliothek «${lib.name}» geladen.`)
          await store(key, next).catch(() => {}) // not kept: downloaded again next time
        }
      } catch (e) {
        if (kept) loaded.set(lib.id, kept)
        onStatus(`Bibliothek «${lib.name}» nicht geladen: ${(e as Error).message}`)
        addEventListener('online', () => loadLibraries(), { once: true })
      }
      loading.delete(lib.id)
      dirty = true
      emit()
    }
  }

  const cloud = {
    account,
    admin: account === 'admin', // the only account that may change central libraries, see firestore.rules
    libraries: [] as Library[],
    allTeams: [] as TeamInfo[], // admin only
    trash: [] as Trash[], // admin only, newest first
    selected,
    // Central drills this coach has not changed; they are not part of the coach's own data.
    isCentral: (id: string) => !values.has(`${own}/drills-${encodeURIComponent(id)}`),

    // Writes what differs between the two states. The app shows it at once; the promise ends when the server has it.
    save(prev: Db, next: Db): Promise<unknown> {
      const index = (db: Db) => new Map<string, unknown>(KINDS.flatMap((k) => (db[k] ?? []).map((x) => [pathOf(k, x), x] as const)))
      const a = index(prev)
      const b = index(next)
      const changed = [...b].filter(([p, x]) => !same(a.get(p), x))
      const big = changed.find(([, x]) => bytes(JSON.stringify(x)) > MAX_BYTES)?.[1] as { title?: string; name?: string } | undefined
      if (big) throw new Error(`«${big.title ?? big.name}» ist zu gross (höchstens 1 MB). Weniger Übungen mit eingebetteten Bildern verwenden.`)
      // A joint training can also be for a team this coach is not in: moving it there would be refused, and the training lost.
      const mine = new Set((next.teams ?? []).map((t) => t.id))
      const stuck = changed.find(([p]) => p.includes('/trainings/') && !mine.has(p.split('/')[1]))?.[1] as Session | undefined
      if (stuck) throw new Error(`«${stuck.title}» ist auch für ein Team, in dem du nicht bist, und ginge verloren. Zuerst dieses Training löschen oder den anderen Coach bitten, es nur seinem Team zuzuordnen.`)
      const shipped = new Set(central().map((d) => pathOf('drills', d)))
      const gone = [...a.keys()].filter((p) => !b.has(p)).reverse() // teams last: the rules check them for their trainings
      const group = uid()
      // Moved to another team is not deleted.
      const deleted = (p: string) => kindOf(p) === 'teams' || (p.includes('/trainings/') && !next.sessions.some((s) => s.id === (a.get(p) as Session).id))
      const done = [
        ...changed.map(([p, x]) => write(p, kindOf(p) === 'teams' ? { owner: account, members: [account], ...(x as TeamInfo) } : x)),
        ...gone.map((p) => write(p, shipped.has(p) ? null : undefined, deleted(p) ? group : undefined)),
      ]
      watchTrainings()
      emit()
      return Promise.all(done)
    },

    setLibrary(id: string, on: boolean) {
      // Switching a library off also forgets which of its drills were deleted, so switching it on again brings them back.
      if (!on) for (const d of loaded.get(id)?.drills ?? []) if (values.get(pathOf('drills', d)) === null) write(pathOf('drills', d), undefined).catch(fail)
      write(`${own}/libraries`, on ? [...selected(), id] : selected().filter((x) => x !== id)).catch(fail)
      emit()
      loadLibraries()
    },

    // Admin only. Readers keep the old version until the new one is complete.
    async upload(id: string, name: string, drills: Drill[]) {
      const version = new Date().toISOString()
      const parts: string[][] = [[]]
      let size = 0
      for (const json of drills.map((d) => JSON.stringify(d))) {
        size += bytes(json) + 1
        if (size > MAX_BYTES) { parts.push([]); size = bytes(json) + 1 }
        parts.at(-1)!.push(json)
      }
      for (const [i, p] of parts.entries()) {
        onStatus(`${name}: ${i + 1} von ${parts.length}…`)
        await setDoc(doc(fs, `libraries/${id}/parts/${version}-${i}`), { version, json: `[${p.join(',')}]` })
      }
      await setDoc(doc(fs, `libraries/${id}`), { name, count: drills.length, version, parts: parts.length })
      for (const old of (await getDocsFromServer(query(collection(fs, `libraries/${id}/parts`), where('version', '<', version)))).docs) await deleteDoc(old.ref)
    },

    // Admin only. Coaches keep the drills they edited themselves.
    async removeLibrary(id: string) {
      await deleteDoc(doc(fs, `libraries/${id}`))
      for (const part of (await getDocsFromServer(collection(fs, `libraries/${id}/parts`))).docs) await deleteDoc(part.ref)
    },

    // Admin only: become owner of any team; from there it is managed like an own one.
    takeOver: (t: TeamInfo) => setDoc(doc(fs, `teams/${t.id}`), { name: t.name, color: t.color, owner: account, members: [...new Set([...(t.members ?? []), account])] }),
    // Admin only: puts everything deleted in one step back where it was.
    async restore(group: string) {
      const items = cloud.trash.filter((t) => t.group === group).sort((a, b) => a.path.length - b.path.length) // the team before its trainings
      const teams = new Set(cloud.allTeams.map((t) => t.id))
      for (const t of items) {
        const [, team, , training] = t.path.split('/')
        if (training) {
          if (!teams.has(team)) throw new Error('Das Team gibt es nicht mehr. Zuerst das Team wiederherstellen.')
          await setDoc(doc(fs, t.path), { json: t.json, rev: uid(), base: '' })
        } else if (!teams.has(team)) {
          const { id: _, ...data } = JSON.parse(t.json) as TeamInfo
          await setDoc(doc(fs, t.path), data)
          teams.add(team)
        }
        await deleteDoc(doc(fs, `trash/${t.id}`))
      }
    },

    async changePassword(old: string, next: string) {
      await reauthenticateWithCredential(auth.currentUser!, EmailAuthProvider.credential(email(account), old))
      await updatePassword(auth.currentUser!, next)
    },
    async logout() {
      await remove('draft').catch(() => {}) // the next account on this device must not get it
      await signOut(auth)
    },
    close() {
      closed = true
      stops.forEach((stop) => stop())
      watchTrainings()
    },
  }

  const stops = [
    listen(collection(fs, own), 'records', () => { loadLibraries() }, fail),
    listen(query(collection(fs, 'teams'), where('members', 'array-contains', account)), 'teams', (fromCache) => {
      online ||= !fromCache
      checkTeams()
    }, fail),
    onSnapshot(collection(fs, 'libraries'), (snap) => {
      cloud.libraries = snap.docs.map((d) => ({ ...(d.data() as Omit<Library, 'id'>), id: d.id }))
      loadLibraries()
      dirty = true
      emit()
    }, fail),
    // shortcut: loads the whole trash; add a limit or a clean-up if it ever holds thousands of entries.
    ...(cloud.admin ? [
      onSnapshot(collection(fs, 'teams'), (snap) => {
        cloud.allTeams = snap.docs.map((d) => ({ ...(d.data() as TeamInfo), id: d.id })).sort((a, b) => a.name.localeCompare(b.name))
        dirty = true
        emit()
      }, fail),
      onSnapshot(collection(fs, 'trash'), (snap) => {
        cloud.trash = snap.docs.map((d) => ({ ...(d.data() as Trash), id: d.id })).sort((a, b) => b.at.localeCompare(a.at))
        dirty = true
        emit()
      }, fail),
    ] : []),
  ]
  return cloud
}
export type Cloud = ReturnType<typeof connect>
