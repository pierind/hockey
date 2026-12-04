# HockeyCoach roadmap

Two directions, decided 2026-11-01: build **A** now; keep **B** possible without starting it. Direction C (a public drill platform) is parked: only mobilesport.ch is openly licensed (CC BY-NC-SA). Since 2026-12-04, **Plan S** is next: the training planner hosted for a few coaches.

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

## Plan S: hosted training planner for a few coaches (decided 2026-12-04)

The training planner goes online on Firebase, with accounts, for the owner and some coach friends. Free, not commercial. The team admin part stays in this repo and runs only locally.

Status 2026-12-04: S1–S4 are live at https://hockeycoach-5bc88.web.app. The access rules, sharing and offline editing were tested there with two accounts, and public sign-up is off. Open: S5. Setup steps: README.

### Decided

| Topic | Decision |
|---|---|
| Hosted | Training planner only. Players, attendance, games and line-ups are not in the hosted build, and their data is never uploaded. |
| Accounts | Account name + password; the same data on every device. |
| Library | Always personal. Drills reach another coach only inside a shared training. |
| Central libraries | Uploaded once by the owner; each coach chooses whether to add them. |
| Trainings | Belong to a team, including the drills in them. A team belongs to the coach who created it. |
| Shared teams | The team's owner invites coaches by account name. Members see, create and edit all trainings of that team. Only the owner invites, removes members, deletes the team or hands it to another member. `admin` can take over any team and restore deleted teams and trainings. |

### Defaults, accepted 2026-12-04

1. **Central libraries: add whole libraries or single drills?** Default: whole libraries, switched on or off in «Einstellungen». Editing one of their drills creates a personal copy.
2. **Does the local version (team admin) need the trainings planned online?** Default: no live connection; they move by backup file. A connection would mean login and sync in the local version too.
3. **Is the Saisonplan part of the hosted planner?** Default: no, same as «Nur Trainingsplanung» today. Sammlungen, Taktiktafel and Auswertung are included.

### How it works

- **Accounts.** The owner creates them in the Firebase console, and public sign-up is switched off. An account is a real e-mail address, and the data is stored under it. Accounts with just a name (`anna`, internally a made-up address) also work, but get no «Passwort vergessen» mail: the owner deletes the account and creates it again with the same name, and nothing is lost. Coaches can change their password in the app.
- **Storage.** Firestore, region europe-west6 (Zurich; cannot be changed later). Its offline cache keeps the planner usable at the rink and syncs later.

| Path | Content | Access |
|---|---|---|
| `users/{name}/…` | own drills, collections, switched-on libraries | that coach |
| `teams/{id}` | name, colour, owner, members | members read, owner writes |
| `teams/{id}/trainings/{id}` | one training (or template) with copies of its drills | members |
| `trash/{id}` | copies of deleted teams and trainings | coaches add, admin restores |
| `libraries/{id}/…` | a central library, packed into a few documents | signed-in coaches read, owner writes |

- **Records are stored as JSON text**, because Firestore does not accept the nested lists in drawings.
- **Central libraries are packed, not stored drill by drill.** They hold 3,730 drills. One document per drill would cost 3,730 reads each time a coach opens the app after a break, so about 13 starts would use up the free 50,000 reads per day. Packed, they are about 55 documents (47 MB), kept on the device until a new version is uploaded.

### Steps

| # | Step | Done when |
|---|---|---|
| S1 | Hosted build without the team admin pages; Firebase Hosting setup | The planner opens at the Firebase address; `npm run dev` still has everything. |
| S2 | Login and cloud storage. `App.change` writes only the changed records; the pages stay as they are | A training planned on the laptop appears on the iPad; editing works offline. |
| S3 | Central libraries: upload (account `admin`) and switches in «Einstellungen» | A coach switches a library on and finds its drills in the Bibliothek. |
| S4 | Shared teams: invite, remove, leave | Two accounts edit the same team's trainings; a third account cannot read them (tested against the security rules). |
| S5 | Move: import existing data by backup file (without players, games and attendance), then switch off GitHub Pages | Own drills and trainings are in the account; the old address is off. |

**Before S5: export a backup from the GitHub Pages version.** It contains the team admin part, so it has to go, but its data exists only in the browser under that address.

The owner's part: create the Firebase project (free Spark plan), enable e-mail/password login and Firestore, and hand over the web config.

### Limits and risks

- **Licences.** Only mobilesport.ch is openly licensed (CC BY-NC-SA). Sharing the Hockey Canada, USA Hockey, IIHF, HockeyShare and Hockeyakademin drills without charge does not by itself make it permitted. They are only readable after login, never in this public repo, and each library can be left out or removed on its own.
- **Two coaches editing the same training at the same time (or one offline):** the first save to arrive wins; the other version is kept as a copy.
- **Joint trainings of several teams** are stored in one team; coaches who are only in the other team do not see them.
- **Size:** a document holds at most 1 MiB. A training with more than about 12 drills with large embedded pictures can exceed it; the app must then say so instead of losing the change.
- **Free plan** (read 2026-12-04): Firestore 1 GiB, 50,000 reads and 20,000 writes per day, 10 GiB transfer per month; Hosting 360 MB per day. It cannot cost anything; a used-up quota pauses the service.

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
