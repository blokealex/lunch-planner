# Lunch planner

A family meal planner with a lunchbox picker for kids.

- **Grown-ups** plan the week's dinners, their own lunches and the kids' packed lunches, and get a shopping list built from all of it.
- **Anyone who takes a packed lunch** (a child, or a grown-up who eats lunches but doesn't plan them) gets their own picker for next week. Each person has their own menu of approved foods, lunch days, won't-eat list and nut rule. They also have their own list of food groups they must pick every day: for a child, all five NHS groups (starchy food, protein, veg, fruit and dairy). Treats and repeats are capped by limits the grown-ups set. The server checks every rule again when a week is sent, so the limits hold even if someone tinkers with the browser.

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

Run `npm run add-user` again with an existing name to change that person's password or role. `npm test` runs the tests.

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
- `GET /api/me`: name, role and next week's Monday
- `GET /api/state`: the whole plan for grown-ups; for kids, only what the picker needs
- `PUT /api/state` (grown-ups): `{ version, state }`. Returns 409 with the latest plan if someone else saved first.
- `POST /api/picks`: `{ week, picks }`. Kids can only send next week. Rule breaks come back as 422 with a list of `errors`.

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
