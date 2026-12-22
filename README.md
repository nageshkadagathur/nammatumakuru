# Namma Tumakuru Connect

Local services, community and events for the people of Tumakuru city, in Kannada and English.
A web app people open from a link and can add to their home screen.

- `docs/`: the app (plain HTML, CSS and JavaScript, no build step). Cloudflare Workers serves this folder (`wrangler.jsonc`), and each push to `main` goes live.
- `docs/config.js`: database address, public key and the help WhatsApp number.
- `docs/i18n.js`: every word shown in the app, in both languages.
- `supabase/migrations/`: tables and access rules. `supabase/functions/account`: sign-up, password reset and account deletion.
- `tests/`: checks for the access rules.

## Common jobs

**Make someone an admin** (after they have joined), in the Supabase SQL editor:
`update profiles set is_admin = true where id = (select id from member_contacts where phone = '98XXXXXXXX');`

**Open a taluk**: add its areas to `areas`, then `update regions set live = true where id = 'gubbi';`.
The sign-up form currently lists areas for the first live region only, so add a region picker in `docs/app.js` at that point.

**Run the tests**: `npx supabase start`, `npx supabase functions serve --no-verify-jwt`, then
`npm i && API_URL=http://127.0.0.1:54321 KEY=<publishable key> DB_URL=<database url> npm test`. Never point them at the live database.

## Known limits

Mobile numbers are not checked by SMS yet. Boost payments are collected outside the app, and an admin then turns the boost on.
