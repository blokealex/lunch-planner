// Store for serverless hosts such as Netlify, where there is no disk that lasts.
// The plan is one JSON blob; each save is a conditional write on its ETag, so two saves can't
// overwrite each other. Logins come from the LUNCH_USERS setting (see scripts/hash-user.js).
//
//   import { getStore } from '@netlify/blobs';
//   createBlobStore(() => getStore('lunch-planner'), { users: JSON.parse(process.env.LUNCH_USERS) })
// Pass a function when the store must be opened per request (Netlify's Lambda-style functions).
import { defaultState } from './defaults.js';

const KEY = 'plan';

export function createBlobStore(blobsOrFn, { users = [] } = {}) {
  const blobs = () => (typeof blobsOrFn === 'function' ? blobsOrFn() : blobsOrFn);
  async function read() {
    const r = await blobs().getWithMetadata(KEY, { type: 'json', consistency: 'strong' });
    return r ? { plan: r.data, etag: r.etag } : { plan: { version: 0, state: defaultState() }, etag: null };
  }

  return {
    getPlan: async () => (await read()).plan,
    async updatePlan(mutator) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const { plan: cur, etag } = await read();
        const state = await mutator(cur);
        const next = { version: cur.version + 1, updatedAt: new Date().toISOString(), state };
        const res = await blobs().setJSON(KEY, next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
        if (res?.modified) return next;
      }
      throw new Error('The plan is busy. Try again.');
    },
    getUsers: async () => users,
    saveUsers: async () => { throw new Error('On this host, logins come from the LUNCH_USERS setting.'); }
  };
}
