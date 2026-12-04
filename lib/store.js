// A tiny JSON-file store: plenty for one family, and easy to back up (copy the data folder).
// Writes go through a queue and a temp-file rename, so two saves never interleave or half-write.
import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultState } from './defaults.js';

export function createStore(dir) {
  const planFile = path.join(dir, 'plan.json');
  const usersFile = path.join(dir, 'users.json');
  let queue = Promise.resolve();

  async function readJson(file, fallback) {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return fallback(); throw e; }
  }
  async function writeJson(file, data) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(tmp, file);
  }
  function serial(fn) {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  }

  const getPlan = () => readJson(planFile, () => ({ version: 0, state: defaultState() }));

  return {
    getPlan,
    /** mutator(plan) returns the new state, or throws; the version goes up by one. */
    updatePlan: mutator => serial(async () => {
      const cur = await getPlan();
      const state = await mutator(cur);
      const next = { version: cur.version + 1, updatedAt: new Date().toISOString(), state };
      await writeJson(planFile, next);
      return next;
    }),
    getUsers: () => readJson(usersFile, () => []),
    saveUsers: users => serial(() => writeJson(usersFile, users))
  };
}
