// Runs the planner on its own. To put it inside an existing Express site instead, see the README.
import path from 'node:path';
import { createApp } from './lib/app.js';
import { createStore } from './lib/store.js';
import { createPush } from './lib/push.js';

const port = Number(process.env.PORT || 3000);
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const secret = process.env.SESSION_SECRET;
if (!secret) {
  console.error('Set SESSION_SECRET to a long random string (see .env.example).');
  process.exit(1);
}

const app = createApp({
  store: createStore(dataDir),
  secret,
  secureCookies: process.env.NODE_ENV === 'production',
  // Optional: notifications. Make keys with `npm run make-push-keys`.
  push: createPush({ publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT })
});

app.listen(port, () => console.log(`Meal planner on http://localhost:${port} (data in ${dataDir})`));
