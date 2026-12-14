// A tiny JSON-file store: plenty for one family, and easy to back up (copy the data folder).
// Each document is one file. Writes go through a queue and a temp-file rename, so two saves
// never interleave or half-write.
//
// Files in DATA_DIR:
//   plan.json      the plan (versioned)
//   users.json     logins made with `npm run add-user` (the fallback list; see lib/auth.js)
//   logins.json    logins managed in the app
//   throttle.json  recent failed logins, for rate limiting
//   push.json      devices signed up for notifications, and who wants which
//   reminders.json reminders already sent, so none goes twice
import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultState } from './defaults.js';

export function createStore(dir) {
  let queue = Promise.resolve();
  const file = name => path.join(dir, `${name}.json`);

  async function read(name, fallback) {
    try { return JSON.parse(await fs.readFile(file(name), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return fallback(); throw e; }
  }
  async function write(name, data) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file(name)}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file(name));
  }
  function serial(fn) {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  }
  /** mutator(current) returns the new value, or throws to change nothing. */
  const update = (name, mutator, fallback) => serial(async () => {
    const next = await mutator(await read(name, fallback));
    await write(name, next);
    return next;
  });

  return docStore({ read, update, getUsers: () => read('users', () => []), saveUsers: users => serial(() => write('users', users)) });
}

/**
 * The shared shape of both stores, built on read(name, fallback) and update(name, mutator, fallback).
 * getUsers is the fallback login list; logins and throttle are kept by the app itself.
 */
export function docStore({ read, update, getUsers, saveUsers }) {
  const emptyPlan = () => ({ version: 0, state: defaultState() });
  return {
    getPlan: () => read('plan', emptyPlan),
    /** mutator(plan) returns the new state, or throws; the version goes up by one. */
    updatePlan: mutator => update('plan', async cur => ({ version: cur.version + 1, updatedAt: new Date().toISOString(), state: await mutator(cur) }), emptyPlan),
    getUsers,
    saveUsers,
    getLogins: () => read('logins', () => []),
    updateLogins: mutator => update('logins', mutator, () => []),
    getThrottle: () => read('throttle', () => ({})),
    updateThrottle: mutator => update('throttle', mutator, () => ({})),
    // Web push: devices and preferences per login (lib/push.js); reminders already sent (lib/reminders.js).
    getPush: () => read('push', () => ({ devices: {}, prefs: {} })),
    updatePush: mutator => update('push', mutator, () => ({ devices: {}, prefs: {} })),
    getReminders: () => read('reminders', () => ({ sent: {} })),
    updateReminders: mutator => update('reminders', mutator, () => ({ sent: {} }))
  };
}
