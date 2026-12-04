import { beforeEach, expect, test, vi } from 'vitest'
import type { Cloud } from './cloud'
import type { Db, Session } from './types'

// In-memory Firestore: documents by path, listeners called after every write. `offline` holds writes back like a lost connection.
const server = vi.hoisted(() => ({ docs: new Map<string, any>(), listeners: new Set<() => void>(), offline: false, held: [] as (() => void)[], refuse: '', pending: false }))
vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }))
vi.mock('firebase/auth', () => ({ getAuth: () => ({}) }))
vi.mock('./db', () => ({ load: async () => undefined, store: async () => {}, remove: async () => {} }))
vi.mock('firebase/firestore', () => {
  type Q = { path: string; field?: string; op?: string; value?: any }
  const find = (q: Q) => [...server.docs].filter(([p, d]) => p.startsWith(`${q.path}/`) && !p.slice(q.path.length + 1).includes('/')
    && (!q.field || (q.op === 'array-contains' ? d[q.field].includes(q.value) : q.op === '<' ? d[q.field] < q.value : d[q.field] === q.value)))
  const write = (apply: () => void, path: string) => new Promise<void>((ok, no) => {
    if (server.refuse && path.includes(server.refuse)) return no(new Error('permission-denied'))
    apply()
    server.listeners.forEach((l) => l())
    if (server.offline) server.held.push(ok)
    else ok()
  })
  const snap = ([path, d]: [string, any]) => ({ id: path.split('/').at(-1), ref: { path }, data: () => d, metadata: { hasPendingWrites: server.pending } })
  return {
    initializeFirestore: () => ({}), persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
    collection: (_: unknown, path: string) => ({ path }), doc: (_: unknown, path: string) => ({ path }),
    where: (field: string, op: string, value: unknown) => ({ field, op, value }), query: (q: Q, w: object) => ({ ...q, ...w }),
    // Like firestore.rules: a changed training must build on the current version.
    setDoc: (r: Q, d: any) => r.path.includes('/trainings/') && server.docs.has(r.path) && d.base !== (server.docs.get(r.path).rev ?? '') ? Promise.reject(new Error('permission-denied')) : write(() => server.docs.set(r.path, structuredClone(d)), r.path),
    writeBatch: () => {
      const steps: [string, any][] = []
      return { set: (r: Q, d: any) => { steps.push([r.path, d]) }, delete: (r: Q) => { steps.push([r.path, undefined]) },
        commit: () => write(() => steps.forEach(([p, d]) => (d ? server.docs.set(p, d) : server.docs.delete(p))), steps.map(([p]) => p).join()) }
    },
    deleteDoc: (r: Q) => write(() => server.docs.delete(r.path), r.path),
    getDocsFromServer: async (q: Q) => ({ docs: find(q).map(snap) }),
    onSnapshot: (q: Q, ...args: any[]) => {
      const next = args.find((a) => typeof a === 'function')
      let last = new Map<string, any>()
      const fire = () => {
        const now = new Map(find(q))
        const changes = [...[...now].filter(([p, d]) => last.get(p) !== d).map((e) => ({ type: 'modified', doc: snap(e) })), ...[...last].filter(([p]) => !now.has(p)).map((e) => ({ type: 'removed', doc: snap(e) }))]
        last = now
        next({ docs: [...now].map(snap), docChanges: () => changes, metadata: { fromCache: false } })
      }
      const later = () => queueMicrotask(fire)
      server.listeners.add(later)
      later()
      return () => server.listeners.delete(later)
    },
  }
})

const tick = () => new Promise((r) => setTimeout(r, 5))
const { connect } = await import('./cloud')
const { newDrill, newTeam, removeTeam } = await import('./model')

async function coach(name: string) {
  const c = { db: undefined as unknown as Db, cloud: undefined as unknown as Cloud, status: '', change: (fn: (d: Db) => Db) => c.cloud.save(c.db, fn(c.db)) }
  c.cloud = connect(name, (d) => { c.db = d }, (s) => { c.status = s })
  await tick()
  return c
}
const training = (id: string, team: string, title = id): Session => ({ id, title, teams: [team], entries: [] })
const add = (s: Session) => (d: Db) => ({ ...d, sessions: [...d.sessions, s] })

beforeEach(() => { server.docs.clear(); server.listeners.clear(); server.held = []; server.offline = false; server.refuse = ''; server.pending = false })

test('a new account gets a team, and its data is there on a second device', async () => {
  const a = await coach('anna')
  expect(a.db.teams).toMatchObject([{ name: 'Mein Team', owner: 'anna', members: ['anna'] }])
  const free = { ...newDrill(), id: 'a/b', title: 'Slalom', scene: { rink: 'full' as const, items: [{ id: 'f', kind: 'free' as const, pts: [[1, 2], [3, 4]] as [number, number][] }] } }
  await a.change((d) => ({ ...d, drills: [free], sessions: [training('t1', d.teams![0].id)] }))
  const b = await coach('anna')
  expect(b.db.drills).toEqual([free])
  expect(b.db.sessions.map((s) => s.id)).toEqual(['t1'])
  expect(b.db.teams).toHaveLength(1)
})

test('only changed records are written', async () => {
  const a = await coach('anna')
  await a.change((d) => ({ ...d, drills: ['x', 'y'].map((id) => ({ ...newDrill(), id, title: id })) }))
  const before = new Map(server.docs)
  await a.change((d) => ({ ...d, drills: d.drills.map((x) => (x.id === 'x' ? { ...x, title: 'neu' } : { ...x })) }))
  expect([...server.docs].filter(([p, d]) => before.get(p) !== d).map(([p]) => p)).toEqual(['users/anna/records/drills-x'])
})

test('an invited coach sees and edits the team trainings, but not the library; leaving keeps them for the owner', async () => {
  const a = await coach('anna')
  const b = await coach('ben')
  const team = a.db.teams![0].id
  await a.change((d) => ({ ...add(training('t1', team))(d), drills: [{ ...newDrill(), id: 'x', title: 'privat' }] }))
  await tick()
  expect(b.db.sessions).toEqual([])
  const members = (list: string[]) => (d: Db) => ({ ...d, teams: d.teams!.map((t) => (t.id === team ? { ...t, members: list } : t)) })
  await a.change(members(['anna', 'ben']))
  await tick()
  expect(b.db.sessions.map((s) => s.id)).toEqual(['t1'])
  expect(b.db.drills).toEqual([])
  await b.change((d) => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, title: 'von Ben' })) }))
  await tick()
  expect(a.db.sessions[0].title).toBe('von Ben')
  await b.change(members(['anna']))
  await tick()
  expect(b.db.sessions).toEqual([])
  expect(b.db.teams).toHaveLength(1)
  expect(a.db.sessions).toHaveLength(1)
})

test('a team can be handed over; whoever then loses their first team gets a new one', async () => {
  const a = await coach('anna')
  const b = await coach('ben')
  const team = (patch: object) => (d: Db) => ({ ...d, teams: d.teams!.map((t) => (t.id === 'start-anna' ? { ...t, ...patch } : t)) })
  await a.change(team({ members: ['anna', 'ben'] }))
  await a.change(team({ owner: 'ben' }))
  await tick()
  expect(b.db.teams!.find((t) => t.id === 'start-anna')).toMatchObject({ owner: 'ben', members: ['anna', 'ben'] })
  const removed = b.change(team({ members: ['ben'] }))
  server.refuse = 'teams/start-anna' // the rules keep anna from overwriting what is now ben's team
  await removed
  await tick()
  expect(a.db.teams).toMatchObject([{ name: 'Mein Team', owner: 'anna', members: ['anna'] }])
  expect(a.db.teams![0].id).not.toBe('start-anna')
  expect(server.docs.get('teams/start-anna').owner).toBe('ben')
})

test('admin restores deleted trainings and teams and takes over a team; moving a training is not deleting', async () => {
  const admin = await coach('admin')
  const a = await coach('anna')
  const second = newTeam([], 'Zweites')
  await a.change((d) => add(training('t1', second.id))(add(training('t2', second.id))({ ...d, teams: [...d.teams!, second] })))
  await a.change((d) => ({ ...d, sessions: d.sessions.map((s) => (s.id === 't1' ? { ...s, teams: ['start-anna'] } : s)) }))
  await a.change((d) => ({ ...d, sessions: d.sessions.map((s) => (s.id === 't1' ? { ...s, teams: [second.id] } : s)) }))
  await tick()
  expect(admin.cloud.trash).toEqual([])
  await a.change((d) => ({ ...d, sessions: d.sessions.filter((s) => s.id !== 't1') }))
  await a.change((d) => removeTeam(d, second.id))
  await tick()
  expect(a.db.sessions).toEqual([])
  const of = (id: string) => admin.cloud.trash.find((t) => t.path.endsWith(id))!.group
  await expect(admin.cloud.restore(of('t1'))).rejects.toThrow('Zuerst das Team')
  expect(of('t2')).toBe(of(second.id))
  await admin.cloud.restore(of(second.id))
  await tick()
  await admin.cloud.restore(of('t1'))
  await tick()
  expect(a.db.teams!.map((t) => t.name)).toEqual(['Mein Team', 'Zweites'])
  expect(a.db.sessions.map((s) => s.id).sort()).toEqual(['t1', 't2'])
  expect(admin.cloud.trash).toEqual([])
  await admin.cloud.takeOver(admin.cloud.allTeams.find((t) => t.id === second.id)!)
  await tick()
  expect(admin.db.teams!.find((t) => t.id === second.id)).toMatchObject({ owner: 'admin', members: ['anna', 'admin'] })
  expect(admin.db.sessions).toHaveLength(2)
  expect(a.cloud.trash).toEqual([])
})

test('trainings written by others are checked; moving a training to another team keeps it', async () => {
  const a = await coach('anna')
  const team = a.db.teams![0].id
  const bad = { ...newDrill(), title: 'x', source: 'javascript:alert(1)' }
  server.docs.set(`teams/${team}/trainings/bad`, { json: JSON.stringify({ ...training('bad', team), entries: [{ id: 'e', drill: bad, minutes: 1, notes: '' }] }) })
  const second = newTeam([], 'Zweites')
  await a.change((d) => add(training('t1', team))({ ...d, teams: [...d.teams!, second] }))
  await a.change((d) => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, teams: [second.id] })) }))
  await tick()
  expect(a.db.sessions.map((s) => [s.id, s.teams])).toEqual([['t1', [second.id]]])
  expect(server.docs.has(`teams/${team}/trainings/t1`)).toBe(false)
})

test('edits made offline are kept, a refused one is reported, an oversized one changes nothing', async () => {
  const a = await coach('anna')
  const team = a.db.teams![0].id
  server.offline = true
  a.change(add(training('t1', team)))
  a.change((d) => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, title: 'zwei' })) }))
  await tick()
  expect(a.db.sessions[0].title).toBe('zwei')
  server.offline = false
  server.held.forEach((ok) => ok())
  await tick()
  expect(a.db.sessions[0].title).toBe('zwei')
  server.refuse = 'trainings'
  await expect(a.change(add(training('t2', team)))).rejects.toThrow('permission-denied')
  expect(() => a.change((d) => ({ ...d, drills: [{ ...newDrill(), title: 'gross', description: 'x'.repeat(1_100_000) }] }))).toThrow('«gross» ist zu gross')
  expect(a.db.drills).toEqual([])
})

test('central library: upload in parts, switch on, edit as own copy, delete, switch off and on again', async () => {
  const admin = await coach('admin')
  const drills = ['l1', 'l2', 'l3'].map((id) => ({ ...newDrill(), id, title: id, description: 'x'.repeat(400_000) }))
  await admin.cloud.upload('lib', 'Quelle', drills)
  await admin.cloud.upload('lib', 'Quelle', drills) // replaces the first version
  expect([...server.docs.keys()].filter((p) => p.includes('/parts/'))).toHaveLength(2)
  const a = await coach('anna')
  expect(a.db.drills).toEqual([])
  a.cloud.setLibrary('lib', true)
  await tick()
  expect(a.db.drills.map((d) => d.id)).toEqual(['l1', 'l2', 'l3'])
  await a.change((d) => ({ ...d, drills: d.drills.filter((x) => x.id !== 'l3').map((x) => (x.id === 'l1' ? { ...x, title: 'meine' } : x)) }))
  await tick()
  expect(a.db.drills.map((d) => d.title)).toEqual(['meine', 'l2'])
  expect([a.cloud.isCentral('l1'), a.cloud.isCentral('l2')]).toEqual([false, true])
  a.cloud.setLibrary('lib', false)
  await tick()
  expect(a.db.drills.map((d) => d.title)).toEqual(['meine'])
  a.cloud.setLibrary('lib', true)
  await tick()
  expect(a.db.drills.map((d) => d.title)).toEqual(['meine', 'l2', 'l3'])
  await admin.cloud.removeLibrary('lib')
  await tick()
  expect(a.db.drills.map((d) => d.title)).toEqual(['meine'])
  expect([...server.docs.keys()].filter((p) => p.startsWith('libraries/'))).toEqual([])
})

test('deleting a team is stopped when a joint training would be lost with it', async () => {
  const a = await coach('anna')
  const b = await coach('ben')
  const [team, bens] = [a.db.teams![0].id, b.db.teams![0].id]
  await a.change((d) => ({ ...add(training('t1', team))(d), teams: [...d.teams!.map((t) => ({ ...t, members: ['anna', 'ben'] })), newTeam([], 'Zweites')] }))
  await tick()
  await b.change((d) => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, teams: [team, bens] })) }))
  await tick()
  expect(() => a.change((d) => removeTeam(d, team))).toThrow('«t1» ist auch für ein Team')
  expect(server.docs.has(`teams/${team}/trainings/t1`)).toBe(true)
  await b.change((d) => ({ ...d, sessions: d.sessions.map((s) => ({ ...s, teams: [bens] })) })) // Ben takes it over
  await tick()
  await a.change((d) => removeTeam(d, team))
  await tick()
  expect(b.db.sessions.map((s) => s.id)).toEqual(['t1'])
})

test('an offline change refused because someone else was first is kept as a copy', async () => {
  const a = await coach('anna')
  const team = a.db.teams![0].id
  const path = `teams/${team}/trainings/t1`
  const show = async (title: string, rev: string, base: string, pending: boolean) => {
    server.pending = pending
    server.docs.set(path, { json: JSON.stringify(training('t1', team, title)), rev, base })
    server.listeners.forEach((l) => l())
    await tick()
  }
  const titles = () => a.db.sessions.map((s) => s.title).sort()
  await show('alt', 'r1', '', false)
  await show('meins', 'r2', 'r1', true) // own change, waiting for the server
  await show('meins', 'r2', 'r1', false) // accepted
  expect(titles()).toEqual(['meins'])
  await show('offline', 'r3', 'r2', true)
  await show('von Ben', 'r9', 'r8', false) // refused: the server's version comes back
  expect(titles()).toEqual(['offline (Kopie)', 'von Ben'])
  expect(a.status).toContain('als Kopie gespeichert')
})

test('accounts with a real e-mail address own their data under the whole address', async () => {
  const a = await coach('ben@club.ch')
  await a.change((d) => ({ ...d, drills: [{ ...newDrill(), id: 'x' }] }))
  expect([...server.docs.keys()].sort()).toEqual(['teams/start-ben@club.ch', 'users/ben@club.ch/records/drills-x'])
  expect((await coach('ben')).db.drills).toEqual([])
})
