// Runs the planner on its own. To put it inside an existing Express site instead, see the README.
import path from 'node:path';
import { createApp } from './lib/app.js';
import { createStore } from './lib/store.js';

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
  secureCookies: process.env.NODE_ENV === 'production'
});

app.listen(port, () => console.log(`Meal planner on http://localhost:${port} (data in ${dataDir})`));
