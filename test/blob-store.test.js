import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBlobStore } from '../lib/blob-store.js';

// Behaves like a Netlify Blobs store for the calls we use.
function fakeBlobs() {
  const items = new Map();
  let n = 0;
  return {
    async getWithMetadata(key) { const v = items.get(key); return v ? { data: structuredClone(v.data), etag: v.etag, metadata: {} } : null; },
    async setJSON(key, data, { onlyIfMatch, onlyIfNew } = {}) {
      const cur = items.get(key);
      if (onlyIfNew && cur) return { modified: false };
      if (onlyIfMatch && cur?.etag !== onlyIfMatch) return { modified: false };
      const etag = `"e${++n}"`;
      items.set(key, { data: structuredClone(data), etag });
      return { modified: true, etag };
    }
  };
}

test('starts with the default plan and bumps the version on save', async () => {
  const store = createBlobStore(fakeBlobs());
  const p0 = await store.getPlan();
  assert.equal(p0.version, 0);
  const p1 = await store.updatePlan(cur => ({ ...cur.state, kidName: 'Sam' }));
  assert.equal(p1.version, 1);
  assert.equal((await store.getPlan()).state.kidName, 'Sam');
});

test('a write that loses a race is retried on the fresh plan', async () => {
  const blobs = fakeBlobs(), store = createBlobStore(blobs);
  await store.updatePlan(cur => cur.state);
  let first = true;
  const p = await store.updatePlan(async cur => {
    if (first) { first = false; await store.updatePlan(c => ({ ...c.state, dislikes: 'egg' })); }
    return { ...cur.state, kidName: 'Sam' };
  });
  assert.equal(p.version, 3);
  assert.equal(p.state.dislikes, 'egg');
  assert.equal(p.state.kidName, 'Sam');
});

test('logins come from the setting', async () => {
  const store = createBlobStore(fakeBlobs(), { users: [{ name: 'alex', role: 'parent', hash: 'x' }] });
  assert.equal((await store.getUsers())[0].name, 'alex');
});

test('logins and login limits work through Blobs too', async () => {
  const { default: bcrypt } = await import('bcryptjs');
  const { addLogin, checkPassword, recordFailure, isThrottled, LIMITS } = await import('../lib/auth.js');
  const store = createBlobStore(fakeBlobs(), { users: [{ name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) }] });
  await addLogin(store, { name: 'jo', role: 'eater', password: 'a-long-password' });
  assert.equal((await checkPassword(store, 'jo', 'a-long-password'))?.role, 'eater');
  assert.equal((await checkPassword(store, 'alex', 'parentpass'))?.role, 'parent');
  for (let i = 0; i < LIMITS.perName; i++) await recordFailure(store, 'jo', '1.2.3.4');
  assert.equal(await isThrottled(store, 'jo', '5.6.7.8'), true);
  assert.equal(await isThrottled(store, 'alex', '5.6.7.8'), false);
});
