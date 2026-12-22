# Namma Tumakuru Connect and Namma Bengaluru Connect

Local services, community and events for Tumakuru city and Bengaluru, in Kannada and English.
A web app people open from a link and can add to their home screen.

- `docs/`: the app (plain HTML, CSS and JavaScript, no build step). Cloudflare Workers serves this folder (`wrangler.jsonc`), and each push to `main` goes live.
- `/` opens as Namma Tumakuru and `/bengaluru` (`docs/bengaluru.html`) as Namma Bengaluru, each with its own link preview and home-screen name.
  It is one app: members always start in their own city and can switch. Keep the two HTML files in step.
- `docs/config.js`: database address, public key and the help WhatsApp number.
- `docs/i18n.js`: every word shown in the app, in both languages.
- `supabase/migrations/`: tables and access rules. `supabase/functions/account`: sign-up, password reset and account deletion.
- `tests/`: checks for the access rules.

## Who is who

A member is a resident of the city whose PIN code they joined with, and a visitor in the other city. Someone with a hometown in one city
who lives in the other is a resident of both. The badge rests on the PIN code the member typed; no address proof is checked.
Visitors can post, but their posts sit in the city's Visitors tab. Only residents create events.
Cab and goods vehicle trips are booking requests that only approved drivers of that kind in that city can see. Fares are agreed outside the app.

## Common jobs

**Make someone an admin** (after they have joined), in the Supabase SQL editor:
`update profiles set is_admin = true where id = (select id from member_contacts where phone = '98XXXXXXXX');`

**Open or close a place**: add its areas to `areas`, then `update regions set live = true where id = 'gubbi';` (`false` closes it).
The city menu and sign-up follow this setting. The PIN code decides the city, so when a second place shares PIN codes with
Tumakuru taluks, narrow each `pin_regex` first.

**Take businesses in another Bengaluru area** (it starts with Indiranagar and Koramangala):
`update areas set listings = true where region_id = 'bengaluru' and name_en = 'Jayanagar';`

**Run the tests**: `npx supabase start`, `npx supabase functions serve --no-verify-jwt`, then
`npm i && API_URL=http://127.0.0.1:54321 KEY=<publishable key> DB_URL=<database url> npm test`. Never point them at the live database.

## Known limits

Mobile numbers are not checked by SMS yet. Boost payments are collected outside the app, and an admin then turns the boost on.
