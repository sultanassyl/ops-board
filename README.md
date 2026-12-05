# Ops Board

Static board over the Supabase `ops` schema (project `jwycbetvndqftdltdtws`). Production: https://ops-board-azure.vercel.app

- `public/`: everything that is served (`index.html`, `app.js`, `style.css`, `config.js`, `vendor/supabase.js`).
- `vercel.json`: no build step, serves `public/`, sets security headers (CSP etc.).
- Access is enforced by Supabase Auth + RLS (`ops.members`), not by the site. Each person sees only their projects.

## Security rules
- `public/config.js` holds only the Supabase URL and the **publishable** key (public by design).
- **Never** put the service role / secret key, DB password, tokens or anyone's login in this repo. If one leaks, tell Sultan immediately so it can be rotated.
- Insert DB values with `textContent` only (never `innerHTML`): rows are written by people and agents.
- Keep the CSP: all JS in files, no inline scripts, no CDNs.

## How to edit
1. Clone, edit files in `public/`.
2. Test locally: `cd public && python3 -m http.server 8765` and open http://127.0.0.1:8765 (log in with your own account).
3. `git commit` and `git push` to `main`. Vercel auto-deploys `main` to production in ~30 s. Other branches get preview deployments.

## How to roll back
- Preferred: `git revert <bad-commit-sha>` then `git push` (a new deploy restores the previous state).
- Emergency: in Vercel → project ops-board → Deployments → previous good deployment → "Promote to Production"/"Instant Rollback", then fix with a revert commit.
- Never force-push `main`.

## Update supabase-js
`npm install` then `cp node_modules/@supabase/supabase-js/dist/umd/supabase.js public/vendor/supabase.js`, test, commit.

## Users
Users are Supabase Auth users linked in `ops.members.auth_user_id` (managed by Sultan/Kai, not from the board).
