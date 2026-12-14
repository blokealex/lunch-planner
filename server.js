// Runs the planner on its own. To put it inside an existing Express site instead, see the README.
import path from 'node:path';
import { createApp } from './lib/app.js';
import { createStore } from './lib/store.js';
import { createPush } from './lib/push.js';
import { runReminders } from './lib/reminders.js';

const port = Number(process.env.PORT || 3000);
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const secret = process.env.SESSION_SECRET;
if (!secret) {
  console.error('Set SESSION_SECRET to a long random string (see .env.example).');
  process.exit(1);
}

const store = createStore(dataDir);
const push = createPush({ publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT });
const app = createApp({
  store,
  secret,
  secureCookies: process.env.NODE_ENV === 'production',
  // Optional: notifications. Make keys with `npm run make-push-keys`.
  push
});

// Lunch reminders: check every 15 minutes (each reminder is only ever sent once).
if (push.enabled) {
  const tick = () => runReminders(store, push).then(r => r.due && console.log(`Reminders: ${r.due} due, ${r.reached} delivered`)).catch(e => console.error('Reminders failed:', e.message));
  setInterval(tick, 15 * 60 * 1000); tick();
}

app.listen(port, () => console.log(`Meal planner on http://localhost:${port} (data in ${dataDir})`));
