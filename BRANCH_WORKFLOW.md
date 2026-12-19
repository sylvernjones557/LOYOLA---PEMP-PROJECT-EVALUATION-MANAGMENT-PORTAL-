# Branch workflow — `main` (live) vs `unlive` (workshop)

> Rule in one line: **nothing reaches the live app except by merging `unlive` into `main`.**

## Branches

| Branch | Meaning | Deploys to |
|---|---|---|
| `main` | Production — what students/staff use | Vercel production → https://loyola-pemp.vercel.app |
| `unlive` | All new work: flaw fixes + advancements | Vercel **preview** deployment only (separate URL) |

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

## Two hard warnings

1. **Firestore rules are LIVE the moment they are deployed**, regardless of
   branch. Never run `firebase deploy --only firestore:rules` from `unlive`
   work until the change is approved for release.
2. **The preview/unlive build talks to the same live Firestore + storage**
   (same `VITE_*` env). Write-heavy tests (submissions, marks) must use a
   dummy batch/test records — never real student data.
