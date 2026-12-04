import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../lib/app.js';
import { createStore } from '../lib/store.js';

let app, store;
const now = () => new Date(2026, 11, 4); // Friday 4 Dec 2026, so next week is 2026-12-07
const H = { 'X-Requested-With': 'fetch' };
const pick = { starch: 'Wholemeal wrap', protein: 'Chicken', veg: 'Pepper strips', fruit: 'Grapes', dairy: 'Cheese cubes' };

before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-'));
  store = createStore(dir);
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'sam', role: 'child', hash: await bcrypt.hash('childpass1', 4) }
  ]);
  app = createApp({ store, secret: 'x'.repeat(40), now });
});

async function login(name, password) {
  const agent = request.agent(app);
  const r = await agent.post('/login').set(H).send({ name, password });
  return { agent, r };
}

test('pages need a login', async () => {
  await request(app).get('/app').expect(302).expect('Location', '/login');
  await request(app).get('/api/state').expect(401);
});

test('wrong password is refused', async () => {
  const { r } = await login('alex', 'nope');
  assert.equal(r.status, 401);
});

test('child sees only picker data and cannot overwrite the plan', async () => {
  const { agent, r } = await login('sam', 'childpass1');
  assert.equal(r.body.go, 'app#pick');
  const s = await agent.get('/api/state').expect(200);
  assert.equal(s.body.state.favourites, undefined);
  assert.deepEqual(Object.keys(s.body.state.weeks), ['2026-12-07']);
  await agent.put('/api/state').set(H).send({ version: 0, state: {} }).expect(403);
});

test('child picks are checked by the server', async () => {
  const { agent } = await login('sam', 'childpass1');
  const bad = await agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: { tue: pick, wed: pick, thu: pick } });
  assert.equal(bad.status, 422);
  assert.match(bad.body.errors.join(), /picked 3 times/);
  await agent.post('/api/picks').set(H).send({ week: '2026-12-14', picks: {} }).expect(400);
  const good = await agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: { tue: pick, wed: { ...pick, starch: 'Pasta salad', protein: 'Ham' }, thu: { starch: 'Oatcakes', protein: 'Hummus', veg: 'Sweetcorn', fruit: 'Pear', dairy: 'Yoghurt pot', extra: 'crisps' } } });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  const plan = await store.getPlan();
  assert.equal(plan.state.weeks['2026-12-07'].kid.thu.extra, 'Crisps');
  assert.ok(plan.state.picked['2026-12-07']);
});

test('parent saves with a version check', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = await agent.get('/api/state').expect(200);
  const state = { ...s.body.state, kidName: 'Sam' };
  const ok = await agent.put('/api/state').set(H).send({ version: s.body.version, state }).expect(200);
  assert.equal(ok.body.version, s.body.version + 1);
  const stale = await agent.put('/api/state').set(H).send({ version: s.body.version, state });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.state.kidName, 'Sam');
});

test('cross-site posts are refused', async () => {
  const { agent } = await login('alex', 'parentpass');
  await agent.put('/api/state').send({ version: 0, state: {} }).expect(403);
});
