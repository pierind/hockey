# HockeyCoach roadmap

Two directions, decided 2026-11-01: build **A** now; keep **B** possible without starting it. Direction C (a shared drill platform) is parked: the imported drills are for private use only, and only mobilesport.ch is openly licensed (CC BY-NC-SA).

## Plan A: personal coach tool (local-first, no server)

Everything stays in the browser (IndexedDB); devices exchange data through the backup file. Each step ships on its own, with tests.

Status 2026-11-01: A1, A2, A3, A4, A6 and A7 are done; A5 waits for the NDS import format.

| # | Step | What it delivers | Done when |
|---|---|---|---|
| A1 | **Rink mode** («Training starten») | Run a training on the iPad: the current drill fills the screen (diagram or original image, coaching points), a countdown for its minutes, the next drill shown, tap/swipe to go on, Posten-Blocks shown side by side, Taktiktafel one tap away. Screen stays on while running. | A planned training can be run start to end on an iPad without leaving the view. |
| A2 | **Upright rink in portrait** | The Taktiktafel (also inside rink mode) turns the rink upright on a portrait screen, so it is about twice as big. Drawings keep their coordinates; only the view rotates. Drill pictures stay as they are (source images contain text). | Board strokes drawn upright show correctly when the iPad is turned. |
| A3 | **Attendance stats** | Per player: trainings present/absent and percentage over a period, from the AWK already recorded; sortable on the Team page. | Team page shows rates for a chosen period. |
| A4 | **Player dossier** | Per player: notes and development goals linked to Schlüsselelemente, with a date; read in the training/attendance context. | A coach can open a player and see goals and notes. |
| A5 | **J+S NDS attendance export** | CSV in the format the J+S NDS import expects, from the AWK. Needs the J+S person number per player (never the AHV number). | **Blocked until the exact NDS import format is confirmed** (template or column spec from the NDS). |
| A6 | **Device transfer** | Import several backup files at once (e.g. all drill sources), and a reminder to export after bigger changes. | One import step sets up a new device. |
| A7 | **Clean drill view** | Hide import metadata lines («Quelle:», «Gruppen:», «Kategorie:», «Alter:», URLs) from drill text in trainings and print; the source stays as one link. | Training sheet shows only setup, flow and coaching points. |

Open questions for A: none that block A1–A4 and A6–A7.

## Plan S: shared training planning with one other coach (proposed 2026-11-22, not decided)

A reduced backend, smaller than B: two coaches share drills, collections and trainings. Neither uses the team functions («Einstellungen» → «Nur Trainingsplanung»), so no player data leaves the browser. Can later grow into B.

### Without any backend (works today)

Both use the same URL (GitHub Pages); each browser has its own data. Sharing is «Backup exportieren» → send the file → «Backup importieren» → «Hinzufügen» (existing records are skipped, changed ones added as «(Import)» copies). Limits: not live, and a backup always contains everything (also players and games, if any were entered). Small additions that would help: export a single training or collection; «Nur Trainingsplanung» as the default for new users.

### Split: what syncs, what stays local

| Synced (shared space) | Only in the browser |
|---|---|
| Drills (with drawings) | Players, dossiers, attendance |
| Collections | Games and line-ups |
| Trainings: title, date, start, Eishalle, entries, notes | Teams, season plans |
| | Settings, editor draft |

Attendance is stripped from a training before upload, so the server never holds data about players.

### Backend: Firebase (Firestore) instead of Supabase

- Firestore has an offline cache and sync built in (the app writes locally, Firebase pushes and pulls; last write wins per document). With Supabase the sync logic would have to be written by hand, which is most of the work.
- Region europe-west6 (Zurich); cannot be changed after the database is created.
- Cost: the free Spark plan needs no credit card and cannot bill; when a quota runs out, that service stops until the next day. Limits (firebase.google.com/pricing and /docs/auth/limits, read 2026-11-22) against the expected use of two coaches:

| Spark limit | Expected use |
|---|---|
| Firestore 1 GiB stored | a few hundred drills: a few MB to tens of MB |
| 50,000 reads/day | each device loads everything once, then only changes: hundreds/day |
| 20,000 writes/day | one write per changed drill/training |
| 10 GiB/month transfer | far below |
| No pause after inactivity | none mentioned (unlike Supabase free projects, paused after a week) |

- Not on Spark: Cloud Storage (files), Cloud Functions, more than one database. So drawings and drill images stay inside the Firestore documents, max 1 MiB per document; check the existing data for drills with large embedded (data:) images first.
- Login: email link («magic link») is limited to **5 emails/day** on Spark, too few. Use **Google sign-in** (no daily limit stated) or **email + password** (password reset 150 emails/day).
- Access: Firestore security rules let only the members of the shared space read and write it.
- Hosting stays on GitHub Pages; only the data goes to Firebase. The Firebase web config is public by design (security is in the rules), so it can live in the repo. Firebase Hosting (free, 360 MB/day) would be an option if the repo should become private without paying for GitHub Pages on a private repo.

### Work needed in the code

1. **Per-record saving.** Today the whole database is one IndexedDB record. Synced like that, every save would rewrite every drill and hit the 20,000 writes/day after a few dozen saves. Drills, collections and trainings become separate documents.
2. **`updatedAt` and deletions.** Drills already have `updatedAt`; trainings and collections need one, and deletions must be recorded (tombstones) so they reach the other device.
3. **Trainings belong to the shared space, not to a team.** Today the Trainings page shows only the active team's trainings, and each coach's default team has its own id, so the other coach's trainings would be invisible.
4. Login screen, Firebase setup, security rules, a sync status indicator; local data stays the working copy (offline at the rink).
5. First upload: the existing local drills, collections and trainings go into the shared space once («Hinzufügen» logic, duplicates skipped).

What the user has to do: create the Firebase project (Google account, Spark plan, Firestore in europe-west6) and hand over the web config.

### Open decisions

1. **One shared space** (both see and edit everything; recommended) **or own data plus «send to»** (clearly more work).
2. **Trainings shared too** (recommended) **or only drills and collections.** Shared trainings mix both coaches' trainings in one list; a filter by author could follow.
3. **Login: Google sign-in or email + password.**
4. **Imported drills and their licences.** B1 says imported drills stay private; only mobilesport.ch is openly licensed (CC BY-NC-SA). A shared space with another coach would share them. Options: sync only own and mobilesport.ch drills, and each coach imports the other sources locally (trainings still carry copies of the drills they use); or accept sharing between two coaches privately. Needs a decision before building.

### Effort (rough)

Clearly smaller than B2 (no player data, no roles, no nDSG work for minors), but still the biggest single step so far: points 1–3 change how data is stored and shown everywhere.

## Plan B: team and club tool (MyIceHockey path)

Only start when several coaches or devices must share live data. B builds on A; nothing in A has to be thrown away.

### B1 Decisions first

- **Backend**: a hosted Postgres with auth and row-level security, in an EU or Swiss region (e.g. Supabase EU). Frontend stays a static site.
- **Data protection (Swiss nDSG)**: the app would hold data about minors. Needed: privacy notice, data minimisation (no AHV number, no health data), access only for the team's coaches, deletion on request, a processing agreement with the host.
- **Roles**: owner (head coach), coach, assistant (read and attendance only). Players and parents only later (B5), if at all.
- **Licences**: imported drills stay in the owner's private library and are never shared with other users; shared libraries only contain own or openly licensed drills.

### B2 Accounts and cloud copy of one coach's data

Login, then the same `Db` that A keeps in IndexedDB is stored per user in the cloud. Local stays the working copy (offline at the rink), synced on open and after saves. Conflict rule: last write wins per record, by `updatedAt`; trainings, drills, players and games are separate records.

### B3 Teams and shared data

A team owns players, games, season plans and trainings; coaches are invited by e-mail. Drills stay per user, shareable into a team library (own drills only).

### B4 Migration

«Backup importieren» into the cloud account turns an A installation into a B account in one step; the backup file keeps working as an export.

### B5 Optional: players and parents

Read-only schedule and line-ups, attendance self-report. Each is a separate decision, because it widens who sees data about minors.

### Cost and effort (rough)

B2 alone is about the size of everything built so far in A; B3 again as much. Hosting is small (free tier to low monthly cost) until many teams use it.
