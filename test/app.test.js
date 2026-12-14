import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../lib/app.js';
import { createStore } from '../lib/store.js';
import { newEater } from '../lib/defaults.js';

let app, store;
const now = () => new Date(2026, 11, 4); // Friday 4 Dec 2026, so next week is 2026-12-07
const H = { 'X-Requested-With': 'fetch' };
const pick = { starch: 'Wholemeal wrap', protein: 'Chicken', veg: 'Pepper strips', fruit: 'Grapes', dairy: 'Cheese cubes' };
const varied = { tue: pick, wed: { ...pick, starch: 'Pasta salad', protein: 'Ham' }, thu: { starch: 'Oatcakes', protein: 'Hummus', veg: 'Sweetcorn', fruit: 'Pear', dairy: 'Yoghurt pot', extra: 'crisps' } };

before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-'));
  store = createStore(dir);
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'sam', role: 'child', hash: await bcrypt.hash('childpass1', 4) },
    { name: 'jo', role: 'eater', hash: await bcrypt.hash('eaterpass1', 4) }
  ]);
  // A plan saved by the first version: one child, stored at the top level.
  await fs.writeFile(path.join(dir, 'plan.json'), JSON.stringify({ version: 3, state: {
    kidName: 'Sam', kidDays: ['tue', 'wed', 'thu'], nutFree: true, dislikes: 'egg', treats: 1, maxRep: 2,
    menu: newEater().menu, favourites: [], picked: { '2026-11-30': '2026-11-27T10:00:00Z' },
    weeks: { '2026-11-30': { kid: { tue: pick } } }
  } }));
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

test('an older plan is brought up to date without losing anything', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = (await agent.get('/api/state').expect(200)).body.state;
  assert.equal(s.eaters.length, 1);
  assert.equal(s.eaters[0].name, 'Sam');
  assert.equal(s.eaters[0].login, 'sam');
  assert.equal(s.eaters[0].dislikes, 'egg');
  assert.deepEqual(s.weeks['2026-11-30'].lunch.p1.tue, pick);
  assert.ok(s.picked['2026-11-30'].p1);
  assert.equal(s.kidName, undefined);
});

test('a child sees only their own picker data and cannot overwrite the plan', async () => {
  const { agent, r } = await login('sam', 'childpass1');
  assert.equal(r.body.go, 'app#pick');
  const s = await agent.get('/api/state').expect(200);
  assert.equal(s.body.state.favourites, undefined);
  assert.equal(s.body.state.eaters.length, 1);
  assert.deepEqual(Object.keys(s.body.state.weeks), ['2026-11-30', '2026-12-07']);
  await agent.put('/api/state').set(H).send({ version: 0, state: {} }).expect(403);
});

test('picks are checked by the server', async () => {
  const { agent } = await login('sam', 'childpass1');
  const bad = await agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: { tue: pick, wed: pick, thu: pick } });
  assert.equal(bad.status, 422);
  assert.match(bad.body.errors.join(), /picked 3 times/);
  const far = await agent.post('/api/picks').set(H).send({ week: '2026-12-14', picks: {} }).expect(400);
  assert.match(far.body.errors.join(), /this week or next week/);
  const thisWeek = await agent.post('/api/picks').set(H).send({ week: '2026-11-30', picks: varied });
  assert.equal(thisWeek.status, 200, JSON.stringify(thisWeek.body));
  const good = await agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: varied });
  assert.equal(good.status, 200, JSON.stringify(good.body));
  const plan = await store.getPlan();
  assert.equal(plan.state.weeks['2026-12-07'].lunch.p1.thu.extra, 'Crisps');
  assert.ok(plan.state.picked['2026-12-07'].p1);
});

test('a parent adds a grown-up with their own menu and rules, and she picks her own lunches', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = await agent.get('/api/state').expect(200);
  const jo = newEater({ id: 'p2', name: 'Jo', login: 'jo', kind: 'adult', days: ['mon', 'fri'] });
  const state = { ...s.body.state, eaters: [...s.body.state.eaters, jo] };
  await agent.put('/api/state').set(H).send({ version: s.body.version, state }).expect(200);

  const j = await login('jo', 'eaterpass1');
  assert.equal(j.r.body.go, 'app#pick');
  const mine = (await j.agent.get('/api/state').expect(200)).body.state;
  assert.equal(mine.eaters[0].name, 'Jo');
  assert.ok(mine.eaters[0].menu.starch.includes('Sourdough sandwich'));
  // Grown-up default: dairy is optional.
  const ok = await j.agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: {
    mon: { starch: 'Sourdough sandwich', protein: 'Chicken', veg: 'Rocket', fruit: 'Apple' },
    fri: { starch: 'Bagel', protein: 'Feta', veg: 'Spinach', fruit: 'Pear' }
  } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  // A child-menu item isn't on her menu.
  const no = await j.agent.post('/api/picks').set(H).send({ week: '2026-12-07', picks: { mon: { ...pick }, fri: { ...pick } } });
  assert.equal(no.status, 422);
  const plan = await store.getPlan();
  assert.equal(plan.state.weeks['2026-12-07'].lunch.p2.mon.starch, 'Sourdough sandwich');
  assert.equal(plan.state.weeks['2026-12-07'].lunch.p1.thu.extra, 'Crisps');
});

test('a picker is found by name when no login name is set', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = (await agent.get('/api/state')).body;
  const state = structuredClone(s.state);
  state.eaters.find(e => e.id === 'p2').login = '';
  state.eaters.find(e => e.id === 'p2').name = 'Jo';
  await agent.put('/api/state').set(H).send({ version: s.version, state }).expect(200);
  const j = await login('jo', 'eaterpass1');
  assert.equal((await j.agent.get('/api/state').expect(200)).body.state.eaters[0].id, 'p2');
});

test('a login with no lunches set up gets a clear message', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = (await agent.get('/api/state')).body;
  const state = { ...s.state, eaters: s.state.eaters.filter(e => e.id !== 'p2') };
  await agent.put('/api/state').set(H).send({ version: s.version, state }).expect(200);
  const j = await login('jo', 'eaterpass1');
  const r = await j.agent.get('/api/state').expect(404);
  assert.match(r.body.error, /No lunches are set up/);
});

test('parent saves with a version check', async () => {
  const { agent } = await login('alex', 'parentpass');
  const s = await agent.get('/api/state').expect(200);
  const state = structuredClone(s.body.state); state.eaters[0].name = 'Samuel';
  const ok = await agent.put('/api/state').set(H).send({ version: s.body.version, state }).expect(200);
  assert.equal(ok.body.version, s.body.version + 1);
  const stale = await agent.put('/api/state').set(H).send({ version: s.body.version, state });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.state.eaters[0].name, 'Samuel');
});

test('cross-site posts are refused', async () => {
  const { agent } = await login('alex', 'parentpass');
  await agent.put('/api/state').send({ version: 0, state: {} }).expect(403);
});
