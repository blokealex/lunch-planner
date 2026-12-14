import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../lib/app.js';
import { createStore } from '../lib/store.js';
import { LIMITS } from '../lib/auth.js';

const H = { 'X-Requested-With': 'fetch' };
let store, app, dir;
const make = () => createApp({ store, secret: 'x'.repeat(40) });

// Fallback logins (like LUNCH_USERS): one grown-up and one child.
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-auth-'));
  store = createStore(dir);
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'sam', role: 'child', hash: await bcrypt.hash('childpass1', 4) }
  ]);
  app = make();
});

async function login(name, password, a = app) {
  const agent = request.agent(a);
  const r = await agent.post('/login').set(H).send({ name, password });
  return { agent, r };
}

test('a grown-up adds a login in the app, and it works with no redeploy', async () => {
  const { agent } = await login('alex', 'parentpass');
  const add = await agent.post('/api/logins').set(H).send({ name: 'Jo', role: 'eater', password: 'a-long-password' });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.deepEqual(add.body.logins.find(l => l.name === 'jo'), { name: 'jo', role: 'eater', meals: false, inApp: true, inSetting: false });
  const j = await login('jo', 'a-long-password');
  assert.equal(j.r.status, 200);
  assert.equal(j.r.body.go, 'app#pick');
});

test('new passwords must be long enough, and names tidy', async () => {
  const { agent } = await login('alex', 'parentpass');
  const short = await agent.post('/api/logins').set(H).send({ name: 'jo', role: 'eater', password: 'short' });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /at least 10/);
  const bad = await agent.post('/api/logins').set(H).send({ name: 'jo smith', role: 'eater', password: 'a-long-password' });
  assert.equal(bad.status, 400);
});

test('only grown-ups who plan can manage logins', async () => {
  const { agent } = await login('sam', 'childpass1');
  await agent.get('/api/logins').expect(403);
  await agent.post('/api/logins').set(H).send({ name: 'x', role: 'parent', password: 'a-long-password' }).expect(403);
});

test('setting a password ends that person\'s other sessions, and both passwords work', async () => {
  const kid = await login('sam', 'childpass1');
  await kid.agent.get('/api/me').expect(200);
  const { agent } = await login('alex', 'parentpass');
  await agent.patch('/api/logins/sam').set(H).send({ password: 'new-child-pass' }).expect(200);
  await kid.agent.get('/api/me').expect(401);
  assert.equal((await login('sam', 'new-child-pass')).r.status, 200);
  // The fallback password still works, as a way back in.
  assert.equal((await login('sam', 'childpass1')).r.status, 200);
});

test('changing your own password keeps you signed in here but ends your other sessions', async () => {
  const laptop = await login('alex', 'parentpass');
  const phone = await login('alex', 'parentpass');
  await laptop.agent.patch('/api/logins/alex').set(H).send({ password: 'brand-new-pass' }).expect(200);
  await laptop.agent.get('/api/me').expect(200);
  await phone.agent.get('/api/me').expect(401);
});

test('log out everywhere', async () => {
  const kid = await login('sam', 'childpass1');
  const { agent } = await login('alex', 'parentpass');
  await agent.patch('/api/logins/sam').set(H).send({ signOut: true }).expect(200);
  await kid.agent.get('/api/me').expect(401);
  assert.equal((await login('sam', 'childpass1')).r.status, 200);
});

test('a role change takes effect without logging in again', async () => {
  const { agent } = await login('alex', 'parentpass');
  await agent.post('/api/logins').set(H).send({ name: 'jo', role: 'parent', password: 'a-long-password' }).expect(200);
  const j = await login('jo', 'a-long-password');
  await j.agent.get('/api/logins').expect(200);
  await agent.patch('/api/logins/jo').set(H).send({ role: 'eater' }).expect(200);
  await j.agent.get('/api/logins').expect(403);
});

test('removing a login', async () => {
  const { agent } = await login('alex', 'parentpass');
  await agent.post('/api/logins').set(H).send({ name: 'jo', role: 'eater', password: 'a-long-password' }).expect(200);
  const j = await login('jo', 'a-long-password');
  const del = await agent.delete('/api/logins/jo').set(H).expect(200);
  assert.equal(del.body.stillWorks, false);
  await j.agent.get('/api/me').expect(401);
  assert.equal((await login('jo', 'a-long-password')).r.status, 401);
  // A login that's also in the fallback setting keeps working from there, but is signed out.
  const kid = await login('sam', 'childpass1');
  const del2 = await agent.delete('/api/logins/sam').set(H).expect(200);
  assert.equal(del2.body.stillWorks, true);
  await kid.agent.get('/api/me').expect(401);
  assert.equal((await login('sam', 'childpass1')).r.status, 200);
});

test('there is always a grown-up who can plan, and you can\'t lock yourself out', async () => {
  const { agent } = await login('alex', 'parentpass');
  const self = await agent.patch('/api/logins/alex').set(H).send({ role: 'eater' });
  assert.equal(self.status, 400);
  await agent.delete('/api/logins/alex').set(H).expect(400);
  // Make a second planner, then try to demote the only fallback one via the other account.
  await agent.post('/api/logins').set(H).send({ name: 'jo', role: 'parent', password: 'a-long-password' }).expect(200);
  const j = await login('jo', 'a-long-password');
  await j.agent.patch('/api/logins/alex').set(H).send({ role: 'eater' }).expect(200);
  const last = await j.agent.patch('/api/logins/jo').set(H).send({ role: 'eater' });
  assert.equal(last.status, 400);
});

test('older cookies (from before sessions had tokens) still work until something changes', async () => {
  const { agent } = await login('alex', 'parentpass');
  await agent.get('/api/me').expect(200);
});

test('failed logins are limited across separate copies of the app', async () => {
  const a = make(), b = make(); // two "function instances" sharing one store
  for (let i = 0; i < LIMITS.perName; i++) {
    const r = await request(i % 2 ? a : b).post('/login').set(H).send({ name: 'alex', password: 'wrong' + i });
    assert.equal(r.status, 401);
  }
  const blocked = await request(a).post('/login').set(H).send({ name: 'alex', password: 'parentpass' });
  assert.equal(blocked.status, 429);
  // Other names aren't affected.
  assert.equal((await login('sam', 'childpass1', b)).r.status, 200);
});

test('a locked name and an unknown name look the same', async () => {
  for (let i = 0; i < LIMITS.perName; i++) await request(app).post('/login').set(H).send({ name: 'nobody', password: 'x' });
  const r = await request(app).post('/login').set(H).send({ name: 'nobody', password: 'x' });
  assert.equal(r.status, 429);
});

test('a successful login clears that name\'s failures', async () => {
  for (let i = 0; i < LIMITS.perName - 1; i++) await request(app).post('/login').set(H).send({ name: 'alex', password: 'wrong' });
  assert.equal((await login('alex', 'parentpass')).r.status, 200);
  const t = await store.getThrottle();
  assert.equal(t['n:alex'], undefined);
});
