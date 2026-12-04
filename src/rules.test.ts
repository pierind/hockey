import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, deleteDoc, doc, getDoc, getFirestore, setDoc } from 'firebase/firestore'
import { expect, test } from 'vitest'

// firestore.rules on the real rules engine: npm run test:rules (needs Java 21). Skipped in the normal test run.
const [host, port] = String(import.meta.env.FIRESTORE_EMULATOR_HOST ?? '').split(':')

function as(email: string) {
  const fs = getFirestore(initializeApp({ projectId: 'demo-hockey', apiKey: 'x' }, email || 'stranger'))
  connectFirestoreEmulator(fs, host, Number(port), email ? { mockUserToken: { sub: email, email } } : undefined)
  return {
    read: (path: string) => getDoc(doc(fs, path)),
    write: (path: string, data: object) => setDoc(doc(fs, path), data),
    remove: (path: string) => deleteDoc(doc(fs, path)),
  }
}
const no = (work: Promise<unknown>) => expect(work).rejects.toMatchObject({ code: 'permission-denied' })

test.skipIf(!host)('access rules: stranger, member, owner', async () => {
  const [stranger, anna, ben, eve, admin] = ['', 'anna@example.com', 'ben@club.ch', 'ben@example.com', 'admin@example.com'].map(as)
  const team = (members: string[], owner = 'anna') => ({ name: 'U12', color: '#000000', owner, members })

  // personal records: only the account itself; ben@club.ch and ben@example.com are two people
  await ben.write('users/ben@club.ch/records/drills-x', { json: '{}' })
  await ben.read('users/ben@club.ch/records/drills-x')
  for (const other of [stranger, anna, eve, admin]) await no(other.read('users/ben@club.ch/records/drills-x'))

  // teams: the owner invites, a member only reads or leaves
  await no(eve.write('teams/start-anna', team(['ben'], 'ben'))) // someone else's first team
  await anna.write('teams/start-anna', team(['anna']))
  await no(ben.read('teams/start-anna'))
  await anna.write('teams/start-anna', team(['anna', 'ben@club.ch']))
  await ben.read('teams/start-anna')
  await no(ben.write('teams/start-anna', team(['anna', 'ben@club.ch', 'ben'])))
  await no(ben.remove('teams/start-anna'))

  // trainings: members only, and a change must build on the current version
  const path = 'teams/start-anna/trainings/t1'
  await anna.write(path, { json: '1', rev: 'r1', base: '' })
  await ben.write(path, { json: '2', rev: 'r2', base: 'r1' })
  await no(anna.write(path, { json: '3', rev: 'r3', base: 'r1' }))
  for (const other of [stranger, eve, admin]) {
    await no(other.read(path))
    await no(other.write(path, { json: '4', rev: 'r4', base: 'r2' }))
  }
  await ben.write('teams/start-anna', team(['anna'])) // leaves
  await no(ben.read(path))
  await anna.remove(path)

  // central libraries: signed-in coaches read, only admin writes
  await admin.write('libraries/lib/parts/1', { json: '[]' })
  await ben.read('libraries/lib/parts/1')
  await no(stranger.read('libraries/lib/parts/1'))
  await no(ben.write('libraries/lib/parts/1', { json: '[]' }))
}, 30_000)
