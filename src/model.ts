import { mid, uid } from './scene'
import { categories, elements, goals, sihfPlan } from './sihf'
import { AGE_CLASSES, ROUTE_LABELS, SYMBOL_LABELS } from './types'
import type { Collection, Db, Drill, Game, Item, PlanWeek, Player, Pt, SeasonPlan, Session, SessionEntry, TeamInfo } from './types'

export type Change = (fn: (db: Db) => Db) => Promise<void>

export const emptyDb = (): Db => migrateDb({ version: 1, drills: [], collections: [], sessions: [], plans: [], games: [] })

// Teams: every training, game, player and season plan belongs to at least one; the app always shows one team at a time.
export const TEAM_COLORS = ['#0c74b4', '#e2001a', '#2f9e44', '#e8590c', '#7048e8', '#0a2342']
export const newTeam = (teams: TeamInfo[], name = `Team ${teams.length + 1}`): TeamInfo => ({ id: uid(), name, color: TEAM_COLORS[teams.length % TEAM_COLORS.length] })
type Owned = { id: string; teams?: string[]; team?: string }
export const inTeam = (x: Owned, team: string) => (x.teams ? x.teams.includes(team) : x.team === team)
// What a team sees: its trainings (templates are shared), games, players and plans.
export const teamView = (db: Db, team: string): Db => ({
  ...db,
  sessions: db.sessions.filter((s) => s.template || inTeam(s, team)),
  games: (db.games ?? []).filter((g) => inTeam(g, team)),
  players: (db.players ?? []).filter((p) => inTeam(p, team)),
  plans: (db.plans ?? []).filter((p) => inTeam(p, team)),
})
// Records added since `prev` without a team go to `team`: whatever a page creates lands in the team it shows.
export function claimNew(prev: Db, next: Db, team: string): Db {
  function claim<T extends Owned>(old: T[] | undefined, list: T[] | undefined, own: (x: T) => boolean, set: (x: T) => T) {
    const ids = new Set((old ?? []).map((x) => x.id))
    return list?.some((x) => !ids.has(x.id) && !own(x)) ? list.map((x) => (ids.has(x.id) || own(x) ? x : set(x))) : list
  }
  const many = (x: Owned) => !!x.teams?.length
  return {
    ...next,
    sessions: claim(prev.sessions, next.sessions, (s) => !!s.template || many(s), (s) => ({ ...s, teams: [team] }))!,
    players: claim(prev.players, next.players, many, (p) => ({ ...p, teams: [team] })),
    games: claim(prev.games, next.games, (g) => !!g.team, (g) => ({ ...g, team })),
    plans: claim(prev.plans, next.plans, (p) => !!p.team, (p) => ({ ...p, team })),
  }
}
// Removes a team; trainings shared with another team stay there, everything only in this team is deleted.
export function removeTeam(db: Db, team: string): Db {
  const drop = (x: Owned) => (x.teams ? x.teams.length === 1 && x.teams[0] === team : x.team === team)
  const players = (db.players ?? []).filter((p) => !drop(p))
  const left = new Set(players.map((p) => p.id))
  return {
    ...db,
    teams: (db.teams ?? []).filter((t) => t.id !== team),
    sessions: db.sessions.filter((s) => s.template || !drop(s)).map((s) => ({
      ...s, teams: s.teams?.filter((t) => t !== team), attendance: s.attendance?.filter((id) => left.has(id)),
    })),
    players: players.map((p) => ({ ...p, teams: p.teams?.filter((t) => t !== team) })),
    games: (db.games ?? []).filter((g) => !drop(g)).map((g) => ({ ...g, lineup: Object.fromEntries(Object.entries(g.lineup).filter(([, id]) => left.has(id))) })),
    plans: (db.plans ?? []).filter((p) => !drop(p)),
  }
}
// What only this team has, for the confirmation before removing it.
export const teamOnly = (db: Db, team: string) => {
  const only = (list: Owned[]) => list.filter((x) => (x.teams ? x.teams.length === 1 && x.teams[0] === team : x.team === team)).length
  return { sessions: only(db.sessions.filter((s) => !s.template)), games: only(db.games ?? []), players: only(db.players ?? []), plans: only(db.plans ?? []) }
}

// Starting team: 20 placeholder players (2 G, 6 D, 12 F) split into two groups, renamed by the coach.
export const dummyTeam = (): Player[] =>
  Array.from({ length: 20 }, (_, i) => ({
    id: uid(),
    name: `Spieler/in ${i + 1}`,
    number: i + 1,
    position: i < 2 ? 'G' : i < 8 ? 'D' : 'F',
    group: i % 2 ? 'Weiss' : 'Blau',
  }))

// Season plan with the SIHF weeks (10 off-ice + 29 ice weeks, same months and breaks); full = with all SIHF goals.
export const newPlan = (name: string, full = false): SeasonPlan => ({
  id: uid(),
  name,
  weeks: sihfPlan.map((w) => ({
    ...(full ? { ...w, trainings: w.trainings.map((t) => [t]) } : { phase: w.phase, week: w.week, month: w.month, breakAfter: w.breakAfter, trainings: [] as string[][], offIce: [], personality: [] }),
    id: uid(),
  })),
})

export const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
// Dates the weeks after `weekId` in the same phase one week apart; after a break, set the next week and fill again.
export function fillDates(weeks: PlanWeek[], weekId: string): PlanWeek[] {
  const i = weeks.findIndex((w) => w.id === weekId)
  const start = weeks[i]?.monday
  if (!start) return weeks
  return weeks.map((w, j) => (j > i && w.phase === weeks[i].phase ? { ...w, monday: addDays(start, (j - i) * 7) } : w))
}
// Standard line-up: 4 forward lines, 3 defence pairs, starting and backup goalie.
// shortcut: fixed slot count; make it configurable if a team plays with fewer or more lines.
export const LINEUP_SLOTS: { line: string; slots: [id: string, label: string][] }[] = [
  ...[1, 2, 3, 4].map((n) => ({ line: `${n}. Sturm`, slots: [[`F${n}-LW`, 'LW'], [`F${n}-C`, 'C'], [`F${n}-RW`, 'RW']] as [string, string][] })),
  ...[1, 2, 3].map((n) => ({ line: `${n}. Verteidigung`, slots: [[`D${n}-LD`, 'LD'], [`D${n}-RD`, 'RD']] as [string, string][] })),
  { line: 'Tor', slots: [['G1', 'Starter'], ['G2', 'Ersatz']] },
]
const SLOT_IDS = new Set(LINEUP_SLOTS.flatMap((l) => l.slots.map(([id]) => id)))
// A player holds at most one slot: putting them in a new slot clears their old one. Empty player clears the slot.
export function setSlot(lineup: Record<string, string>, slot: string, player: string) {
  const next = Object.fromEntries(Object.entries(lineup).filter(([k, v]) => k !== slot && v !== player))
  return player ? { ...next, [slot]: player } : next
}
// Attendance per player over the trainings with recorded AWK, optionally within a date range (inclusive; a range drops undated trainings).
export function attendance(sessions: Session[], from = '', to = '') {
  const recorded = sessions.filter((s) => s.attendance && !s.template && (!(from || to) || (s.date && (!from || s.date >= from) && (!to || s.date <= to))))
  const present = (id: string) => recorded.filter((s) => s.attendance!.includes(id)).length
  return { total: recorded.length, present }
}

// Removes a player from the team, every attendance list and every line-up.
export const removePlayer = (db: Db, id: string): Db => ({
  ...db,
  players: (db.players ?? []).filter((p) => p.id !== id),
  sessions: db.sessions.map((s) => (s.attendance ? { ...s, attendance: s.attendance.filter((x) => x !== id) } : s)),
  games: (db.games ?? []).map((g) => ({ ...g, lineup: Object.fromEntries(Object.entries(g.lineup).filter(([, v]) => v !== id)) })),
})
export const longDate = (date: string) => new Date(`${date}T00:00`).toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
export const gameTitle = (g: Game) => `${g.away ? 'Auswärts bei' : 'Heim gegen'} ${g.opponent || '?'}`

// Players by group (in first-seen order), e.g. [['Blau', [...]], ['Weiss', [...]]].
export function groupPlayers(players: Player[]): [string, Player[]][] {
  const groups = new Map<string, Player[]>()
  for (const p of players) groups.set(p.group || 'Ohne Gruppe', [...(groups.get(p.group || 'Ohne Gruppe') ?? []), p])
  return [...groups]
}

// Trainings (not templates) dated within the 7 days from monday.
export const sessionsInWeek = (sessions: Session[], monday: string) =>
  sessions.filter((s) => !s.template && s.date && s.date >= monday && s.date <= addDays(monday, 6))
// Schlüsselelemente the drills of these trainings cover.
export const coveredElements = (sessions: Session[]) => new Set(sessions.flatMap((s) => s.entries.flatMap((e) => e.drill.elements)))

export const newDrill = (author = LOCAL_AUTHOR): Drill => ({
  id: uid(),
  title: '',
  description: '',
  keyPoints: [''],
  categories: [],
  elements: [],
  offIce: false,
  draft: true,
  scene: { rink: 'full', items: [] },
  author,
  updatedAt: '',
})

export const badNumber = (m?: number) => m !== undefined && !(Number.isFinite(m) && m >= 0)

// What is missing before a drill counts as completed (drafts may skip these).
export const drillProblems = (d: Drill) =>
  [
    !d.title.trim() && 'Titel',
    !d.description.trim() && 'Beschreibung',
    !d.keyPoints.some((k) => k.trim()) && 'mindestens ein Coaching-Punkt',
    !d.categories.length && 'mindestens eine Erscheinungsform',
  ].filter((p): p is string => !!p)

// Author of drills made in the local tool, which has no accounts.
export const LOCAL_AUTHOR = 'admin'
// Hosted planner: an account is its e-mail address; made-up ones at example.com go by the name alone. Also in firestore.rules.
export const accountOf = (email: string) => email.trim().toLowerCase().replace(/@example\.com$/, '')
// What other coaches see of an account.
export const shortName = (account: string) => account.split('@')[0]
// Author of an imported drill by the host of its source (see scripts/import-*.mjs); sportngin.com hosts the USA Hockey PDFs.
const AUTHORS: [RegExp, string][] = [
  [/hockeyakademin\.se$/, 'Svenska Ishockeyförbundet'],
  [/hockeycanada\.ca$/, 'Hockey Canada'],
  [/(usahockey|admkids|sportngin)\.com$/, 'USA Hockey'],
  [/iihf\.com$/, 'IIHF'],
  [/hockeyshare\.com$/, 'HockeyShare'],
  [/mobilesport\.ch$/, 'BASPO / J+S (mobilesport.ch)'],
]
export function authorOf(source?: string) {
  if (!source) return LOCAL_AUTHOR
  const host = new URL(source).hostname
  return AUTHORS.find(([re]) => re.test(host))?.[1] ?? host.replace(/^www\./, '')
}

// Spielfeldbegrenzung lines were replaced by the Toblerone (2026-10-11); convert them so drills saved before still open.
// shortcut: only data already in this browser is converted, old backup files are rejected on import; drop once no old data exists.
export function migrateDrill(d: Drill): Drill {
  const items = d.scene.items.map((it) => {
    const old = it as unknown as { id: string; kind: string; from: Pt; to: Pt }
    if (old.kind !== 'boundary') return it
    const rot = Math.round((Math.atan2(old.to[1] - old.from[1], old.to[0] - old.from[0]) * 180) / Math.PI / 15) * 15
    return { id: old.id, kind: 'toblerone', at: mid(old.from, old.to), rot } as Item
  })
  // Drills from before the author field (2026-10-31) get one; a cleared author stays empty.
  return { ...d, author: d.author ?? authorOf(d.source), scene: { ...d.scene, items } }
}
// Drills only, so an imported backup is migrated like the stored data without gaining a dummy team.
export const migrateDrills = (db: Db): Db => ({
  ...db,
  drills: db.drills.map(migrateDrill),
  sessions: db.sessions.map((s) => ({ ...s, entries: s.entries.map((e) => ({ ...e, drill: migrateDrill(e.drill) })) })),
})
// Data from before teams existed (and imported backups without teams) goes into the first team.
export function migrateDb(db: Db): Db {
  const teams = db.teams?.length ? db.teams : [newTeam([], 'Mein Team')]
  const empty: Db = { version: 1, drills: [], collections: [], sessions: [] }
  return { ...claimNew(empty, { ...migrateDrills(db), players: db.players ?? dummyTeam(), plans: db.plans ?? [], games: db.games ?? [] }, teams[0].id), teams }
}

// One read-only collection per Erscheinungsform, derived from the drills' categories so it never goes stale.
export const categoryCollections = (db: Db): Collection[] =>
  categories.map((c) => ({ id: c.id, name: c.label, drillIds: db.drills.filter((d) => d.categories.includes(c.id)).map((d) => d.id) }))

// Saves an edited training entry as its own library drill and points only that entry at it.
export const saveVariant = (db: Db, sessionId: string, entryId: string, d: Drill): Db => ({
  ...upsertDrill(db, d),
  sessions: db.sessions.map((s) =>
    s.id !== sessionId ? s : { ...s, entries: s.entries.map((e) => (e.id === entryId ? { ...e, drill: structuredClone(d) } : e)) }),
})

export const upsertDrill = (db: Db, d: Drill): Db => ({
  ...db,
  drills: db.drills.some((x) => x.id === d.id) ? db.drills.map((x) => (x.id === d.id ? d : x)) : [...db.drills, d],
})

// Collections lose the reference; sessions keep their snapshots.
export const deleteDrill = (db: Db, id: string): Db => ({
  ...db,
  drills: db.drills.filter((d) => d.id !== id),
  collections: db.collections.map((c) => ({ ...c, drillIds: c.drillIds.filter((x) => x !== id) })),
})

export const duplicateDrill = (d: Drill): Drill => ({
  ...structuredClone(d),
  id: uid(),
  title: `${d.title} (Kopie)`,
  updatedAt: new Date().toISOString(),
})

export const addEntries = (s: Session, drills: Drill[]): Session => ({
  ...s,
  entries: [...s.entries, ...drills.map((d) => ({ id: uid(), drill: structuredClone(d), minutes: d.minutes ?? 10, notes: '' }))],
})

export const duplicateSession = (s: Session): Session => ({
  ...structuredClone(s),
  id: uid(),
  title: `${s.title} (Kopie)`,
  final: undefined, // a copy starts as a plan
  attendance: undefined,
  entries: s.entries.map((e) => ({ ...structuredClone(e), id: uid() })),
})

// Adds an imported backup to the current data without overwriting anything. Identical records (same id and
// content) are skipped; a drill or training whose id exists with different content is added as a copy «(Import)»,
// and collections point at those copies.
export function mergeDb(current: Db, incoming: Db) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const added = { drills: 0, collections: 0, sessions: 0, players: 0, plans: 0, games: 0 }
  let skipped = 0
  const drillIds = new Map<string, string>() // imported id -> id used here
  function add<T extends { id: string }>(list: T[], items: T[], kind: keyof typeof added, rename: (x: T) => T, onCopy?: (from: string, to: string) => void) {
    const out = [...list]
    for (const x of items) {
      const existing = list.find((y) => y.id === x.id)
      if (existing && same(existing, x)) {
        skipped++
        continue
      }
      const copy = existing ? { ...rename(x), id: uid() } : x
      if (existing) onCopy?.(x.id, copy.id)
      out.push(copy)
      added[kind]++
    }
    return out
  }
  const drills = add(current.drills, incoming.drills, 'drills', (d) => ({ ...d, title: `${d.title} (Import)` }), (from, to) => drillIds.set(from, to))
  // A collection that exists on both sides is combined: its missing drills are appended, nothing is removed.
  const collections = [...current.collections]
  for (const c of incoming.collections) {
    const ids = c.drillIds.map((id) => drillIds.get(id) ?? id)
    const i = collections.findIndex((x) => x.id === c.id)
    if (i < 0) {
      collections.push({ ...c, drillIds: ids })
      added.collections++
      continue
    }
    const extra = ids.filter((id) => !collections[i].drillIds.includes(id))
    if (!extra.length) {
      skipped++
      continue
    }
    collections[i] = { ...collections[i], drillIds: [...collections[i].drillIds, ...extra] }
    added.collections++
  }
  const sessions = add(current.sessions, incoming.sessions, 'sessions', (s) => ({ ...s, title: `${s.title} (Import)` }))
  const players = add(current.players ?? [], incoming.players ?? [], 'players', (p) => ({ ...p, name: `${p.name} (Import)` }))
  const plans = add(current.plans ?? [], incoming.plans ?? [], 'plans', (p) => ({ ...p, name: `${p.name} (Import)` }))
  const games = add(current.games ?? [], incoming.games ?? [], 'games', (g) => ({ ...g, opponent: `${g.opponent} (Import)` }))
  const teams = [...(current.teams ?? []), ...(incoming.teams ?? []).filter((t) => !current.teams?.some((x) => x.id === t.id))]
  return { db: { ...current, drills, collections, sessions, players, plans, games, teams }, added, skipped }
}

// An imported backup for the hosted planner: no data about players, its teams are matched by name or created new (their ids may
// belong to another account), and drills not edited since they were imported count as the ones already here.
export function forHosted(current: Db, incoming: Db): Db {
  const here = current.teams ?? []
  const teams = new Map((incoming.teams ?? []).map((t) => [t.id, here.find((x) => x.id === t.id) ?? here.find((x) => x.name === t.name) ?? { id: uid(), name: t.name, color: t.color }]))
  const drills = new Map(current.drills.map((d) => [d.id, d]))
  return {
    version: 1,
    drills: incoming.drills.map((d) => (drills.get(d.id)?.updatedAt === d.updatedAt ? drills.get(d.id)! : d)),
    collections: incoming.collections,
    sessions: incoming.sessions.map((s) => ({ ...s, attendance: undefined, teams: s.teams && [...new Set(s.teams.map((t) => teams.get(t)!.id))] })),
    teams: [...new Set(teams.values())],
  }
}
// Collections without drills that are not in the library right now (e.g. a central library switched off).
export function knownDrills(db: Db): Db {
  const ids = new Set(db.drills.map((d) => d.id))
  return { ...db, collections: db.collections.map((c) => ({ ...c, drillIds: c.drillIds.filter((id) => ids.has(id)) })) }
}

// New training from a template or an earlier training: fresh ids, no date, starts as a plan.
export const fromTemplate = (s: Session): Session => ({ ...duplicateSession(s), title: s.title, date: undefined, template: undefined, teams: undefined })

// Consecutive entries joined by `parallel` form one Posten-Block.
export function blocks(s: Session): SessionEntry[][] {
  const out: SessionEntry[][] = []
  s.entries.forEach((e, i) => (i && e.parallel ? out[out.length - 1].push(e) : out.push([e])))
  return out
}
// Changeover between consecutive exercises/blocks; rotating between Posten inside a block has none.
export const CHANGE_MINUTES = 2

// Posten areas in rink metres [x, y, w, h] (rink 60 × 30, see Rink.tsx): thirds end at the blue lines.
const THIRDS: [string, number, number][] = [['links', 0, 22.5], ['Mitte', 22.5, 15], ['rechts', 37.5, 22.5]]
export const ZONES: { id: string; label: string; rect: [number, number, number, number] }[] = [
  { id: 'all', label: 'Ganzes Feld', rect: [0, 0, 60, 30] },
  { id: 'h1', label: 'Hälfte links', rect: [0, 0, 30, 30] },
  { id: 'h2', label: 'Hälfte rechts', rect: [30, 0, 30, 30] },
  ...THIRDS.map(([n, x, w], i) => ({ id: `t${i + 1}`, label: `Drittel ${n}`, rect: [x, 0, w, 30] as [number, number, number, number] })),
  ...[['oben links', 0, 0], ['oben rechts', 30, 0], ['unten links', 0, 15], ['unten rechts', 30, 15]].map(([n, x, y], i) =>
    ({ id: `q${i + 1}`, label: `Viertel ${n}`, rect: [x, y, 30, 15] as [number, number, number, number] })),
  ...['oben', 'unten'].flatMap((v, r) => THIRDS.map(([n, x, w], i) =>
    ({ id: `s${3 * r + i + 1}`, label: `Sechstel ${n} ${v}`, rect: [x, 15 * r, w, 15] as [number, number, number, number] }))),
]
export const ZONE_IDS = new Set(ZONES.map((z) => z.id))
const AUTO_ZONES = [[], ['all'], ['h1', 'h2'], ['t1', 't2', 't3'], ['q1', 'q2', 'q3', 'q4'], ['s1', 's2', 's3', 's4', 's5'], ['s1', 's2', 's3', 's4', 's5', 's6']]
// Zone of each Posten in a block: the chosen one, else by the number of Posten (more than 6 share the whole rink).
export const postenZones = (entries: SessionEntry[]) =>
  entries.map((e, i) => ZONES.find((z) => z.id === (e.zone ?? AUTO_ZONES[entries.length]?.[i] ?? 'all'))!)
// Every group visits every Posten, so a block takes the sum: the time each player spends at each exercise.
export const blockMinutes = (b: SessionEntry[]) => b.reduce((sum, e) => sum + e.minutes, 0)

// Blocks with their start/end in minutes from the training start, changeovers included.
export function timeline(s: Session) {
  let t = 0
  return blocks(s).map((entries, i) => {
    const from = (t += i ? CHANGE_MINUTES : 0)
    t += blockMinutes(entries)
    return { entries, from, to: t }
  })
}
export const totalMinutes = (s: Session) => timeline(s).at(-1)?.to ?? 0
// Drill text for reading: without the metadata paragraphs the import scripts append (source, groups, age, links); the editor keeps them.
const META = /^(Quelle|Gruppen|Kategorie|Category|Alter|Posted by|Video|Animation|Drill PDF|Übung PDF):|^https?:\/\/\S+$/
export const drillText = (description: string) => description.split('\n\n').filter((p) => !META.test(p.trim())).join('\n\n').trim()
// Training sheet: the notes paragraphs of imported drills («Notes: …») go under Notizen instead of the description.
const NOTE = /^(Notes?|Bemerkung|Comments):\s*/i
export function drillSections(description: string) {
  const parts = drillText(description).split('\n\n').map((p) => p.trim()).filter(Boolean)
  return { text: parts.filter((p) => !NOTE.test(p)).join('\n\n'), notes: parts.filter((p) => NOTE.test(p)).map((p) => p.replace(NOTE, '')) }
}

// Rink mode steps: a single drill is one step; a Posten-Block is one step per rotation, all Posten shown together,
// each rotation getting an equal share of the block so the run takes as long as the plan.
export const runSteps = (s: Session) =>
  blocks(s).flatMap((entries) => entries.map((_, r) => ({ entries, rotation: entries.length > 1 ? r + 1 : 0, minutes: blockMinutes(entries) / entries.length })))
// 'HH:MM' plus minutes, wrapping at midnight.
export function clock(start: string, minutes: number) {
  const [h, m] = start.split(':').map(Number)
  const t = (((h * 60 + m + Math.round(minutes)) % 1440) + 1440) % 1440
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}

// What a training needs: Posten in one block run at the same time, so they add up; the busiest block decides.
export function needs(s: Session) {
  const most = (k: 'players' | 'goalies') => Math.max(0, ...blocks(s).map((b) => b.reduce((n, e) => n + (e.drill[k] ?? 0), 0)))
  const material = [...new Set(s.entries.map((e) => e.drill.material?.trim()).filter((m): m is string => !!m))]
  return { players: most('players'), goalies: most('goalies'), material }
}

export function moveIndex<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

const has = (texts: string[], needle: string) => !needle || texts.some((t) => t.toLowerCase().includes(needle))
const tagged = (d: Drill, category: string, element: string) =>
  (!category || d.categories.includes(category)) && (!element || d.elements.includes(element))

export function filterDrills(drills: Drill[], q: string, category: string, element: string, place: '' | 'on' | 'off', age = '') {
  const needle = q.trim().toLowerCase()
  return drills.filter(
    (d) => tagged(d, category, element) && (!place || d.offIce === (place === 'off')) && (!age || !!d.ages?.includes(age)) && has([d.title, d.description, ...d.keyPoints, d.author ?? ''], needle),
  )
}

// Suggestion order: drills focused on the chosen Erscheinungsform, then completed ones (own drills; imports stay drafts), then ones with a picture.
export function rankDrills(drills: Drill[], category: string) {
  const score = (d: Drill) => (category && d.primary === category ? 4 : 0) + (d.draft ? 0 : 2) + (d.scene.items.length || d.image ? 1 : 0)
  return [...drills].sort((a, b) => score(b) - score(a))
}

// A training matches when its title/notes or one of its drills match, and one drill carries the category/element.
export function filterSessions(sessions: Session[], q: string, category: string, element: string) {
  const needle = q.trim().toLowerCase()
  return sessions.filter(
    (s) =>
      (!(category || element) || s.entries.some((e) => tagged(e.drill, category, element))) &&
      (has([s.title, s.notes ?? '', ...s.entries.flatMap((e) => [e.notes, e.drill.title, e.drill.description, ...e.drill.keyPoints])], needle)),
  )
}

// ISO 8601 week of a 'YYYY-MM-DD' date, e.g. '2025-W49' (sorts chronologically).
export function isoWeek(date: string) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)) // Thursday of the same week decides the year
  const week = Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
export const monthKey = (date: string) => date.slice(0, 7)
export const monthLabel = (key: string) =>
  new Intl.DateTimeFormat('de-CH', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-01T00:00:00Z`))

export type StatusFilter = '' | 'final' | 'planned'
// Dated trainings (not templates) within [from, to] (inclusive, 'YYYY-MM-DD', empty = open) with the given status.
export const selectSessions = (sessions: Session[], status: StatusFilter, from: string, to: string) =>
  sessions.filter((s) => s.date && !s.template && (!from || s.date >= from) && (!to || s.date <= to) && (!status || (status === 'final') === !!s.final))

// Minutes per Erscheinungsform and period. A drill with several Erscheinungsformen splits its minutes equally,
// so the rows add up to the trainings' total; drills without one count under ''. All nine categories are listed.
export function categoryMinutes(sessions: Session[], key: (date: string) => string) {
  const periods = new Set<string>()
  const minutes = new Map<string, Record<string, number>>()
  for (const s of sessions) {
    if (!s.date) continue
    const p = key(s.date)
    periods.add(p)
    for (const e of s.entries) {
      const cats = e.drill.categories.length ? e.drill.categories : ['']
      for (const c of cats) {
        const row = minutes.get(c) ?? {}
        row[p] = (row[p] ?? 0) + e.minutes / cats.length
        minutes.set(c, row)
      }
    }
  }
  const ids = [...categories.map((c) => c.id), ...(minutes.has('') ? [''] : [])]
  return {
    periods: [...periods].sort(),
    rows: ids.map((category) => {
      const byPeriod = minutes.get(category) ?? {}
      return { category, byPeriod, total: Object.values(byPeriod).reduce((a, b) => a + b, 0) }
    }),
  }
}

type Tally = { count: number; minutes: number }
export type PeriodStat = { period: string; final: Tally; planned: Tally }
// Trainings per week or month, split into definitive and planned (draft). Undated trainings are left out.
export function periodStats(sessions: Session[], key: (date: string) => string): PeriodStat[] {
  const rows = new Map<string, PeriodStat>()
  for (const s of sessions) {
    if (!s.date) continue
    const k = key(s.date)
    const row = rows.get(k) ?? { period: k, final: { count: 0, minutes: 0 }, planned: { count: 0, minutes: 0 } }
    const t = s.final ? row.final : row.planned
    t.count++
    t.minutes += totalMinutes(s)
    rows.set(k, row)
  }
  return [...rows.values()].sort((a, b) => a.period.localeCompare(b.period))
}

// --- Backup validation: imported files are untrusted, so check everything before replacing data.

type Obj = Record<string, unknown>
const SYMBOLS: string[] = Object.keys(SYMBOL_LABELS)
const STYLES: string[] = Object.keys(ROUTE_LABELS)
const RINKS = ['full', 'half', 'zone']
const CATEGORY_IDS = new Set(categories.map((c) => c.id))
const ELEMENT_IDS = new Set(elements.map((e) => e.id))
// Backups from before the renumbering (2026-11-01): «Schlittschuhe steuern» (EF04, its element E01 is now D17) merged into EF03,
// EF05–EF10 moved down by one. Element ids that no longer exist are dropped instead of rejecting the file.
const OLD_EF: Record<string, string> = { EF04: 'EF03', EF05: 'EF04', EF06: 'EF05', EF07: 'EF06', EF08: 'EF07', EF09: 'EF08', EF10: 'EF09' }
const knownElements = (ids: string[], known: Set<string> = ELEMENT_IDS) => [...new Set(ids.map((e) => (e === 'E01' ? 'D17' : e)))].filter((e) => known.has(e))
// shortcut: an old backup is recognised by EF10 or E01; one using neither keeps its EF ids. Drop once no old backups exist.
function renumberOld(drills: Obj[]) {
  const ids = drills.flatMap((d) => [...(strs(d.categories) ? d.categories : []), ...(strs(d.elements) ? d.elements : []), d.primary])
  if (!ids.includes('EF10') && !ids.includes('E01')) return
  for (const d of drills) {
    if (strs(d.categories)) d.categories = [...new Set(d.categories.map((c) => OLD_EF[c] ?? c))]
    if (isStr(d.primary)) d.primary = OLD_EF[d.primary] ?? d.primary
  }
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isPt = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(isNum)
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr)
const opt = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v)
const unique = (ids: unknown[]) => new Set(ids).size === ids.length

function need(ok: boolean, msg: string): asserts ok {
  if (!ok) throw new Error(msg)
}

function checkItem(it: unknown, w: string) {
  need(isObj(it) && isStr(it.id), `${w}: ungültiges Element`)
  if (SYMBOLS.includes(it.kind as string)) need(isPt(it.at) && opt(it.rot, isNum) && opt(it.label, isStr), w)
  else if (it.kind === 'route') need(STYLES.includes(it.style as string) && isPt(it.from) && isPt(it.to) && opt(it.ctrl, isPt) && opt(it.via, (v) => Array.isArray(v) && v.every(isPt)), w)
  else if (it.kind === 'free') need(Array.isArray(it.pts) && it.pts.every(isPt), w)
  else if (it.kind === 'text') need(isPt(it.at) && isStr(it.text), w)
  else need(false, `${w}: unbekannter Typ «${String(it.kind)}»`)
}

function checkDrill(d: unknown, w: string) {
  need(isObj(d) && isStr(d.id) && isStr(d.title) && isStr(d.description) && strs(d.keyPoints) && isStr(d.updatedAt), `${w}: Felder fehlen`)
  need(strs(d.categories) && d.categories.every((c) => CATEGORY_IDS.has(c)), `${w}: unbekannte Erscheinungsform`)
  const cats = d.categories
  need(opt(d.primary, (p) => cats.includes(p as string)), `${w}: ungültiger Hauptfokus`)
  need(strs(d.elements), `${w}: Felder fehlen`)
  d.elements = knownElements(d.elements)
  need(opt(d.ages, (a) => strs(a) && a.every((x) => AGE_CLASSES.includes(x))), `${w}: unbekannte Altersklasse`)
  need(opt(d.minutes, (m) => isNum(m) && m >= 0), `${w}: ungültige Dauer`)
  need(opt(d.players, (m) => isNum(m) && m >= 0) && opt(d.goalies, (m) => isNum(m) && m >= 0) && opt(d.material, isStr), `${w}: ungültige Angaben zu Spieler/innen oder Material`)
  need(opt(d.author, isStr), `${w}: ungültige Autor/in`)
  need(typeof d.offIce === 'boolean' && typeof d.draft === 'boolean', `${w}: Felder fehlen`)
  // Imported files are untrusted: only http(s) links and inline images, never javascript: or other schemes.
  need(opt(d.source, (s) => isStr(s) && /^https?:\/\//.test(s)) && opt(d.image, (s) => isStr(s) && /^(https:\/\/|data:image\/(png|jpeg|gif|webp);base64,)/.test(s)), `${w}: ungültige Quelle oder ungültiges Bild`)
  need(isObj(d.scene) && RINKS.includes(d.scene.rink as string) && Array.isArray(d.scene.items), `${w}: ungültiges Diagramm`)
  d.scene.items.forEach((it, i) => checkItem(it, `${w}, Element ${i + 1}`))
  need(unique(d.scene.items.map((it: Obj) => it.id)), `${w}: doppelte Element-IDs`)
}

export function validateDb(x: unknown): Db {
  need(isObj(x), 'Keine gültige Backup-Datei')
  need(x.version === 1, `Unbekannte Backup-Version: ${String(x.version)}`)
  need(Array.isArray(x.drills) && Array.isArray(x.collections) && Array.isArray(x.sessions), 'Backup unvollständig')
  renumberOld([...x.drills, ...x.sessions.flatMap((s) => (isObj(s) && Array.isArray(s.entries) ? s.entries.map((e) => (isObj(e) ? e.drill : null)) : []))].filter(isObj))
  x.drills.forEach((d, i) => checkDrill(d, `Übung ${i + 1}`))
  const drillIds = new Set(x.drills.map((d: Obj) => d.id))
  need(drillIds.size === x.drills.length, 'Doppelte Übungs-IDs')
  x.collections.forEach((c, i) => {
    need(isObj(c) && isStr(c.id) && isStr(c.name) && opt(c.description, isStr) && strs(c.drillIds), `Sammlung ${i + 1}: Felder fehlen`)
    need(c.drillIds.every((id) => drillIds.has(id)), `Sammlung ${i + 1}: verweist auf fehlende Übung`)
  })
  x.sessions.forEach((s, i) => {
    need(isObj(s) && isStr(s.id) && isStr(s.title) && opt(s.date, isStr) && opt(s.final, (f) => typeof f === 'boolean') && opt(s.notes, isStr) && opt(s.venue, isStr) && opt(s.template, (t) => typeof t === 'boolean') && opt(s.start, (t) => isStr(t) && /^\d{2}:\d{2}$/.test(t)) && Array.isArray(s.entries), `Training ${i + 1}: Felder fehlen`)
    s.entries.forEach((e, j) => {
      const w = `Training ${i + 1}, Eintrag ${j + 1}`
      need(isObj(e) && isStr(e.id) && isNum(e.minutes) && e.minutes >= 0 && isStr(e.notes) && opt(e.parallel, (b) => typeof b === 'boolean') && opt(e.zone, isStr), `${w}: Felder fehlen`)
      if (e.zone !== undefined && !ZONE_IDS.has(e.zone as string)) delete e.zone // unknown zone: placed automatically
      checkDrill(e.drill, w)
    })
    need(unique(s.entries.map((e: Obj) => e.id)), `Training ${i + 1}: doppelte Eintrags-IDs`)
  })
  need(opt(x.players, Array.isArray) && opt(x.plans, Array.isArray), 'Backup unvollständig')
  const players = (x.players ?? []) as unknown[]
  players.forEach((p, i) => {
    if (isObj(p) && strs(p.goals)) p.goals = knownElements(p.goals)
    need(isObj(p) && isStr(p.id) && isStr(p.name) && opt(p.number, isNum) && ['F', 'D', 'G'].includes(p.position as string) && opt(p.group, isStr)
      && opt(p.goals, (g) => strs(g) && g.every((e) => ELEMENT_IDS.has(e))) && opt(p.notes, (n) => Array.isArray(n) && n.every((x) => isObj(x) && isStr(x.date) && isStr(x.text))), `Spieler/in ${i + 1}: Felder fehlen`)
  })
  const playerIds = new Set(players.map((p) => (p as Obj).id))
  x.sessions.forEach((s: Obj, i) => need(opt(s.attendance, (a) => strs(a) && a.every((id) => playerIds.has(id))), `Training ${i + 1}: Anwesenheit verweist auf unbekannte Spieler/in`))
  need(opt(x.games, Array.isArray), 'Backup unvollständig')
  const games = (x.games ?? []) as unknown[]
  // Backups from before 2026-12-04 can have deleted players in a line-up.
  for (const g of games) if (isObj(g) && isObj(g.lineup)) g.lineup = Object.fromEntries(Object.entries(g.lineup).filter(([, v]) => playerIds.has(v)))
  games.forEach((g, i) =>
    need(isObj(g) && isStr(g.id) && isStr(g.opponent) && opt(g.away, (b) => typeof b === 'boolean') && opt(g.venue, isStr) && opt(g.date, isStr) && opt(g.start, (t) => isStr(t) && /^\d{2}:\d{2}$/.test(t)) && opt(g.notes, isStr)
      && isObj(g.lineup) && Object.entries(g.lineup).every(([k, v]) => SLOT_IDS.has(k) && playerIds.has(v)), `Spiel ${i + 1}: Felder fehlen oder ungültige Aufstellung`))
  const known = new Set([...ELEMENT_IDS, ...goals.map((g) => g.id)])
  const codes = (v: unknown) => strs(v) && v.every((c) => known.has(c))
  const keep = (v: unknown) => (strs(v) ? knownElements(v, known) : v)
  ;((x.plans ?? []) as unknown[]).forEach((p, i) => {
    const w = `Saisonplan ${i + 1}`
    need(isObj(p) && isStr(p.id) && isStr(p.name) && Array.isArray(p.weeks), `${w}: Felder fehlen`)
    p.weeks.forEach((k: unknown, j) => {
      if (isObj(k)) Object.assign(k, { trainings: Array.isArray(k.trainings) ? k.trainings.map(keep) : k.trainings, offIce: keep(k.offIce), personality: keep(k.personality) })
      need(isObj(k) && isStr(k.id) && isStr(k.phase) && isNum(k.week) && opt(k.month, isStr) && opt(k.monday, isStr) && opt(k.special, isStr)
        && Array.isArray(k.trainings) && k.trainings.every(codes) && codes(k.offIce) && codes(k.personality) && opt(k.notes, isStr) && opt(k.breakAfter, isStr),
      `${w}, Woche ${j + 1}: ungültig`)
    })
  })
  // Teams: references to teams the file does not contain are dropped; those records then go to the active team.
  need(opt(x.teams, (t) => Array.isArray(t) && t.every((k) => isObj(k) && isStr(k.id) && isStr(k.name) && isStr(k.color))), 'Teams ungültig')
  const teamIds = new Set(((x.teams ?? []) as Obj[]).map((t) => t.id))
  need(teamIds.size === ((x.teams ?? []) as unknown[]).length, 'Doppelte IDs')
  for (const r of [...x.sessions, ...players] as Obj[]) {
    need(opt(r.teams, strs), 'Ungültige Team-Zuordnung')
    if (r.teams) r.teams = (r.teams as string[]).filter((t) => teamIds.has(t))
  }
  for (const r of [...games, ...((x.plans ?? []) as unknown[])] as Obj[]) {
    need(opt(r.team, isStr), 'Ungültige Team-Zuordnung')
    if (r.team !== undefined && !teamIds.has(r.team)) delete r.team
  }
  need(unique(x.collections.map((c: Obj) => c.id)) && unique(x.sessions.map((s: Obj) => s.id)) && playerIds.size === players.length && unique(games.map((g) => (g as Obj).id)), 'Doppelte IDs')
  return x as unknown as Db
}

// --- Calendar export (RFC 5545) of dated trainings; templates are left out.
// shortcut: floating local times without VTIMEZONE, so a device set to another time zone shows the same clock time; add Europe/Zurich if clubs abroad use it.
const icsText = (t: string) => t.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n')
// Lines over 75 bytes are folded (CRLF + space) without splitting a UTF-8 character.
function fold(line: string) {
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (bytes + n > 75) [out[out.length], cur, bytes] = [cur, ' ', 1]
    cur += ch
    bytes += n
  }
  return [...out, cur].join('\r\n')
}
// shortcut: a game is entered as 2 hours (3×20 min plus breaks); add a duration field if teams want it exact.
const GAME_MINUTES = 120
export function toIcs(sessions: Session[], games: Game[], now = new Date()) {
  const stamp = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
  const event = (id: string, date: string, start: string | undefined, minutes: number, summary: string, description: string, status: string, location?: string) => [
    'BEGIN:VEVENT',
    `UID:${id}@hockey-planner`, // stable, so importing again updates the event instead of duplicating it
    `DTSTAMP:${stamp}`,
    ...(start ? [`DTSTART:${date.replaceAll('-', '')}T${start.replace(':', '')}00`, `DURATION:PT${minutes}M`] : [`DTSTART;VALUE=DATE:${date.replaceAll('-', '')}`]),
    `SUMMARY:${icsText(summary)}`,
    ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
    ...(location ? [`LOCATION:${icsText(location)}`] : []),
    `STATUS:${status}`,
    'END:VEVENT',
  ]
  const events = [
    ...sessions.filter((s) => s.date && !s.template).flatMap((s) => event(s.id, s.date!, s.start, totalMinutes(s), s.title,
      [...s.entries.map((e) => `${e.drill.title || 'Ohne Titel'} (${e.minutes} Min.)`), s.notes].filter(Boolean).join('\n'), s.final ? 'CONFIRMED' : 'TENTATIVE', s.venue)),
    ...games.filter((g) => g.date).flatMap((g) => event(g.id, g.date!, g.start, GAME_MINUTES, `Spiel: ${gameTitle(g)}`, g.notes ?? '', 'CONFIRMED', g.venue)),
  ]
  return [...['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//hockey-planner//DE', ...events, 'END:VCALENDAR'].map(fold), ''].join('\r\n')
}
