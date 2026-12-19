# Branch workflow — `main` (live) vs `unlive` (workshop)

> Rule in one line: **nothing reaches the live app except by merging `unlive` into `main`.**

## Branches

| Branch | Meaning | Deploys to |
|---|---|---|
| `main` | Production — what students/staff use | Vercel production → https://loyola-pemp.vercel.app |
| `unlive` | All new work: flaw fixes + advancements | Staging Vercel project → https://loyola-pemp-staging.vercel.app (+ previews on the live project, see warning 2) |

## Protection (set 2026-12-19)

- GitHub branch protection on `main`: direct pushes are **rejected for everyone
  (admins included)**; changes land only via pull request. Force-push and
  deletion are disabled.
- Vercel's production branch is `main`: pushes to `unlive` build a preview and
  never touch the production domain.

## Day-to-day

1. Work always on `unlive`: `git switch unlive`
2. Commit + push to `unlive`. Test on the Vercel preview URL / locally.
3. When approved, open a PR `unlive → main`, merge it — that merge is the
   release to production.
4. After release, fast-forward `unlive` from `main` if they diverged
   (the merge PR normally keeps them in sync).

## Staging environment (set 2026-12-19)

`unlive` has its own fully separate stack, so write-testing there cannot
touch live data:

- **Vercel project** `loyola-pemp-staging` (same GitHub repo), production
  branch = `unlive`, domain https://loyola-pemp-staging.vercel.app
- **Firebase project** `loyola-pemp-staging`, `(default)` database, asia-south1.
  The same `firestore.rules` are deployed there via
  `firebase deploy --config firebase-staging.json --only firestore:rules --project loyola-pemp-staging`
- **Storage bucket** `loyola-pem-staging` (separate from live `loyola-pem`)
- Frontend/API config is env-driven (`VITE_FIREBASE_*`, `FIREBASE_*`,
  `SUPABASE_S3_BUCKET`); unset = live config. All staging values live only
  in the staging Vercel project's env vars.

**One-time manual step (Firebase Console, project `loyola-pemp-staging`):**
Authentication → enable the **Google** provider, and add authorized domains:
`localhost`, `loyola-pemp-staging.firebaseapp.com`,
`loyola-pemp-staging.vercel.app`. Until this is done, sign-in on staging
will fail with `auth/operation-not-allowed` / unauthorized-domain.

## Two hard warnings

1. **Firestore rules are LIVE the moment they are deployed to the live
   project**, regardless of branch. Deploy rules to staging freely with the
   command above; deploy to live (`loyola-pemp`, default `firebase.json`)
   only at release time.
2. **Preview deployments on the LIVE Vercel project still use the live
   database** (committed fallback config). Write-test **only** on the
   staging project domain above — never on a live-project preview URL.
