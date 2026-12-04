# HockeyCoach
Hockey training planner tool: design drills on an ice rink using the SIHF symbol legend, keep them in a library, group them in collections and plan printable training sessions. Data stays in the browser (IndexedDB); use backup export/import to keep a copy.

Scope and decisions: [docs/planning-tool-mvp.md](docs/planning-tool-mvp.md). Categories are read from [docs/reference/sihf-u12-development-plan.md](docs/reference/sihf-u12-development-plan.md).

## Run

Requires Node 24 LTS.

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # unit tests
npm run build   # static site in dist/
npm run e2e     # browser workflow + offline test (first time: npx playwright install chromium)
npm run test:rules # access rules of the hosted planner on the Firestore emulator (needs Java 21); run it after changing firestore.rules
```

## Import drills (private use)

```sh
node scripts/import-mobilesport.mjs   # → private/mobilesport.json (121 drills from mobilesport.ch)
```

Load the file with «Backup importieren → Hinzufügen». Imported drills arrive as drafts with the original
diagram (loaded from the source site, so online only) and a source link; draw your own diagram to replace it.
`private/` is gitignored: the fetched content is for private use and must not be committed to this public repo.

## Hosted planner (Firebase)

`npm run deploy` builds the training planner with accounts, without the team admin, and publishes it. `npm run dev` stays the
local tool with everything; `npm run dev -- --mode hosted` runs the hosted version. One-time setup in the
[Firebase console](https://console.firebase.google.com) (free Spark plan):

1. Create a project.
2. Authentication: enable **Email/Password**. Under Settings → User actions, switch **sign-up off** (otherwise anyone can create an account and read the libraries) and leave email enumeration protection on.
3. Firestore: create the default database, production mode, region **europe-west6** (cannot be changed later).
4. Project settings: add a web app and copy `apiKey` and `projectId` into `.env.hosted`.
5. `npm run firebase login`, then `npm run deploy` (the project id is in `.firebaserc`).
6. Authentication → Users: add one user per coach with their real e-mail address, plus `admin@example.com`. The data belongs to that address. Other coaches see only the part before the @; the team's owner sees the whole address. Forgotten password: «Reset password» in the console sends a mail.
   Accounts as `name@example.com` also work and log in with just the name. They get no mail: delete the user and add it again with the same name; the data stays. Never give such a name to another person, they would get the old data.
7. Log in as `admin` and upload the files from `private/` under «Einstellungen» → «Zentrale Bibliotheken».
8. Backup export and import are under «Einstellungen», for `admin` only.

## Publish

`.github/workflows/pages.yml` builds and deploys to GitHub Pages on every push to `main`
(one-time: repository Settings → Pages → Source: GitHub Actions). The app then runs at
https://pierind.github.io/hockey/, can be installed to the home screen and works offline.
Data stays in each browser; move it between devices with backup export / import («Hinzufügen»).
