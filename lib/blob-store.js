// Store for serverless hosts such as Netlify, where there is no disk that lasts.
// Each document (plan, logins, throttle) is one JSON blob. Every save is a conditional write on
// the blob's ETag, retried on a fresh read if someone else saved first, so saves can't overwrite
// each other. The fallback logins come from the LUNCH_USERS setting (see scripts/make-users.js).
//
//   import { getStore } from '@netlify/blobs';
//   createBlobStore(() => getStore('lunch-planner'), { users: JSON.parse(process.env.LUNCH_USERS) })
// Pass a function when the store must be opened per request.
import { docStore } from './store.js';

export function createBlobStore(blobsOrFn, { users = [] } = {}) {
  const blobs = () => (typeof blobsOrFn === 'function' ? blobsOrFn() : blobsOrFn);

  async function readWithTag(name, fallback) {
    const r = await blobs().getWithMetadata(name, { type: 'json', consistency: 'strong' });
    return r ? { data: r.data, etag: r.etag } : { data: fallback(), etag: null };
  }

  return docStore({
    read: async (name, fallback) => (await readWithTag(name, fallback)).data,
    async update(name, mutator, fallback) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data, etag } = await readWithTag(name, fallback);
        const next = await mutator(data);
        const res = await blobs().setJSON(name, next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
        if (res?.modified) return next;
      }
      throw new Error('The planner is busy. Try again.');
    },
    getUsers: async () => users,
    saveUsers: async () => { throw new Error('On this host, fallback logins come from the LUNCH_USERS setting.'); }
  });
}
