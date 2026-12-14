# Lunch planner

A family meal planner with a lunchbox picker for kids.

- **Grown-ups** plan the week's dinners, their own lunches and the kids' packed lunches, and get a shopping list built from all of it.
- **Anyone who takes a packed lunch** (a child, or a grown-up who eats lunches but doesn't plan them) gets their own picker for this week or next. Each person has their own menu of approved foods, lunch days, won't-eat list and nut rule. They also have their own list of food groups they must pick every day: for a child, all five NHS groups (starchy food, protein, veg, fruit and dairy). Treats and repeats are capped by limits the grown-ups set. The server checks every rule again when a week is sent, so the limits hold even if someone tinkers with the browser.

Everyone logs in. Nothing is public.

## Run it locally

Needs Node 22.9 or newer.

```sh
npm install
cp .env.example .env          # then put a long random string in SESSION_SECRET
npm run add-user -- alex parent    # plans everything
npm run add-user -- jo eater       # a grown-up who picks their own lunches
npm run add-user -- sam child
npm start                     # http://localhost:3000
```

Once you're in, grown-ups who plan can add more logins, set passwords and log people out on the planner's **Logins** tab, with no restart or redeploy. Logins made with `add-user` (or `LUNCH_USERS` on Netlify) keep working as a fallback, so a forgotten password set in the app is never a lockout. Run `npm run add-user` again with an existing name to change that fallback password or role. `npm test` runs the tests.

Then, on the planner's Lunchboxes tab, add each lunch eater and put their login name under "Their picker". That's how their picker finds them.

## How it fits together

| Path | What it is |
| --- | --- |
| `server.js` | Starts the app on its own |
| `lib/app.js` | The Express app: logins, the API, and the rules check on the server |
| `lib/store.js` | Saves `plan.json` and `users.json` in `DATA_DIR` with atomic writes |
| `lib/defaults.js` | The starting menu and favourite dinners |
| `public/rules.js` | Lunchbox rules shared by the browser and the server |
| `public/app.js`, `views/app.html` | The planner and the picker |

API (all JSON; every change needs the header `X-Requested-With: fetch`):

- `POST /login`, `POST /logout`
- `GET /api/me`: name, role, and this and next week's Mondays
- `GET/POST /api/logins`, `PATCH/DELETE /api/logins/:name` (grown-ups who plan): manage logins, including `meals` (can plan family meals)
- `PATCH /api/meals` (logins that can plan meals): `{ version, weeks: { <week>: { dinners, got, more } }, favourites }`
- `GET /api/push`, `POST/DELETE /api/push/devices`, `PATCH /api/push/prefs`, `POST /api/push/test`: notifications
- `GET /api/state`: the whole plan for grown-ups; for kids, only what the picker needs
- `PUT /api/state` (grown-ups): `{ version, state }`. Returns 409 with the latest plan if someone else saved first.
- `POST /api/picks`: `{ week, picks }`. `picks` can be one day or several, so a week can be saved a day at a time; the reply says whether the week is now `complete`. Pickers can send this week or next week. Rule breaks come back as 422 with a list of `errors`.

## The shopping list

The list is built from dinner ingredients, lunches and anything added by hand:
- **Lunch foods become what you buy.** "Tuna & sweetcorn" becomes tinned tuna, sweetcorn and mayonnaise, counted per lunch ("Cucumber · 3 lunches"). The starter menus come with these filled in; edit them under a person's picker settings → "Shopping: what to buy for each food". A food with nothing set is bought as itself.
- **Amounts add up.** "2 onions" + "1 onion" makes "Onions × 3", and "500g beef mince" + "0.5kg beef mince" makes "1 kg". Tins, packs, jars, bunches, ml and l work too. Singular and plural count as the same thing.
- **Shop sections.** Items are grouped as fruit & veg, bakery, meat & fish, dairy & eggs, chilled, tins & cupboard, frozen and other, guessed from the name. Move an item with the section menu beside it, and the planner remembers.
- **Cupboard staples** (oil, salt, mayonnaise and so on) go under "Check you have". The list is editable at the bottom of the Shopping list tab.

Anyone who plans meals can move sections and edit the staples. The logic is in `public/shopping.js`.

## Skipping a day

On the Lunchboxes tab, each day's card has a **No packed lunch** button, for a trip, an inset day or school dinners that day. The day shows as "no lunch" in that person's picker. It's left off the shopping list, and doesn't count towards the week being picked or towards reminders. Only grown-ups who run the planner can skip days.

## Notifications and reminders

The planner can be added to a phone's Home Screen, and can send notifications (web push):
- **When someone sends their lunches**, to anyone who plans meals and has asked for it (Notifications button → "Tell me when someone sends their lunches").
- **Reminders to pick lunches**, set per person on the Lunchboxes tab: a weekly reminder about next week (default Sunday 5pm, UK time), and an optional Monday 7am nudge about this week. Nobody is reminded about a week they've already sent.

Each device signs up from the **Notifications** button. On iPhone and iPad, that only works once the planner has been added to the Home Screen (Share → Add to Home Screen) and opened from there.

Setup: run `npm run make-push-keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`LUNCH_VAPID_…` on Netlify). Without them, notifications are switched off and everything else works. Self-hosted, `server.js` checks for due reminders every 15 minutes. On Netlify, a scheduled function in the website repo does it every hour.

## Security notes

- Passwords are stored only as bcrypt hashes, and new passwords need at least 10 characters.
- Failed logins are counted in the shared store (per login name and per address), so the limit holds even when several copies of the app run at once: 10 failures for one name, or 30 from one address, in 15 minutes.
- Sessions are signed, HTTP-only, SameSite=Strict cookies. Every request re-checks the login, so removing someone, changing their role, setting their password or "Log out everywhere" takes effect at once.
- Every change needs the header `X-Requested-With: fetch`, so other sites can't post to it.

## Hosting it on your own site

It's a small Express app that keeps its data in files, so the host has to run Node and keep a folder between restarts. Always serve it over HTTPS and set `NODE_ENV=production`.

**If your site is already an Express app**, mount the planner under a path:

```js
import { createApp } from 'lunch-planner';          // npm install github:blokealex/lunch-planner
import { createStore } from 'lunch-planner/store';

site.use('/lunch', createApp({
  store: createStore('/var/lib/lunch-planner'),
  secret: process.env.LUNCH_SESSION_SECRET,
  secureCookies: true
}));
```

Every link and request in the pages is relative, so it works at `/lunch` or any other path. To add logins, run `add-user` with `DATA_DIR` set to the same folder.

**If your site runs on a server you control** but isn't Express, run this as its own service (systemd or pm2), for example on `lunch.yoursite.co.uk`, behind the same nginx or Caddy that serves your site.

**If your site is static** (GitHub Pages, Netlify, plain shared hosting), it can't run this. Use a small Node host with a persistent disk, such as Render (with a disk), Fly.io (with a volume) or Railway (with a volume). Then link to it from your site.

### On Netlify (how colcombe.co.uk runs it)

Netlify has no lasting disk, so there the plan lives in Netlify Blobs (`lib/blob-store.js`) and the app runs as a Netlify Function. Logins come from a `LUNCH_USERS` environment variable instead of `users.json`. Make the whole value with:

```sh
npm run make-users
```

It asks for each person's name, what they do (p plans the meals, e is a grown-up who picks their own lunches, c is a child) and a password, then prints one line. Paste that line, from `[` to `]`, into Netlify as `LUNCH_USERS`. Run it again with everyone to add or change a login, since it replaces the whole list. The function code and `netlify.toml` live in the website repo.

### Backups

Everything is in `DATA_DIR`: `plan.json` (the plan) and `users.json` (logins, with bcrypt-hashed passwords). Copy that folder to back it up.
