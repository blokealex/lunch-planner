import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../lib/app.js';
import { createStore } from '../lib/store.js';
import { newEater } from '../lib/defaults.js';

const H = { 'X-Requested-With': 'fetch' };
const now = () => new Date(2026, 11, 14, 12); // Monday 14 Dec 2026
let store, app;

beforeEach(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-meals-'));
  store = createStore(dir);
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'alexandra', role: 'eater', hash: await bcrypt.hash('eaterpass1', 4) },
    { name: 'huey', role: 'child', hash: await bcrypt.hash('childpass1', 4) }
  ]);
  const huey = newEater({ id: 'p1', name: 'Huey', login: 'huey', kind: 'child' });
  const alexandra = newEater({ id: 'p2', name: 'Alexandra', kind: 'adult', days: ['mon', 'tue'] });
  await store.updatePlan(cur => ({ ...cur.state, eaters: [huey, alexandra], weeks: { '2026-12-14': {
    dinners: { mon: { meal: 'Fish pie', ingr: 'Fish\nPotatoes' } },
    lunch: { p1: { tue: { starch: 'Pitta pocket', protein: 'Hummus' } } }
  } } }));
  app = createApp({ store, secret: 'x'.repeat(40), now });
});

async function login(name, password) {
  const agent = request.agent(app);
  const r = await agent.post('/login').set(H).send({ name, password });
  return { agent, r };
}
async function giveMeals(on = true) {
  const { agent } = await login('alex', 'parentpass');
  await agent.patch('/api/logins/alexandra').set(H).send({ meals: on }).expect(200);
}

test('without the tick, a grown-up picker sees only their own lunches', async () => {
  const { agent } = await login('alexandra', 'eaterpass1');
  const s = (await agent.get('/api/state').expect(200)).body.state;
  assert.equal(s.favourites, undefined);
  assert.equal(s.weeks['2026-12-14'].dinners, undefined);
  await agent.patch('/api/meals').set(H).send({ version: 1, favourites: [] }).expect(403);
});

test('with the tick, they see and edit dinners, the shopping list and favourites', async () => {
  await giveMeals();
  const { agent, r } = await login('alexandra', 'eaterpass1');
  assert.equal(r.body.go, 'app');
  assert.equal((await agent.get('/api/me')).body.meals, true);
  const got = (await agent.get('/api/state').expect(200)).body;
  const w = got.state.weeks['2026-12-14'];
  assert.equal(w.dinners.mon.meal, 'Fish pie');
  assert.ok(w.lunchItems.includes('Hummus'), 'lunch items for the shopping list');
  assert.equal(got.state.eaters.length, 1, 'still only their own lunch settings');
  assert.equal(got.state.weeks['2026-12-14'].lunch.p1, undefined, 'not other people\'s lunches');
  const ok = await agent.patch('/api/meals').set(H).send({ version: got.version, weeks: { '2026-12-14': { dinners: { mon: { meal: 'Lasagne', ingr: 'Pasta sheets' } }, got: ['pasta sheets'], more: ['Bin bags'] } }, favourites: [{ name: 'Lasagne', ingr: 'Pasta sheets' }] });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const plan = await store.getPlan();
  assert.equal(plan.state.weeks['2026-12-14'].dinners.mon.meal, 'Lasagne');
  assert.deepEqual(plan.state.weeks['2026-12-14'].more, ['Bin bags']);
  assert.equal(plan.state.favourites[0].name, 'Lasagne');
  assert.equal(plan.state.weeks['2026-12-14'].lunch.p1.tue.starch, 'Pitta pocket', 'lunches untouched');
  assert.equal(plan.state.eaters.length, 2, 'people untouched');
});

test('the meals save ignores anything else and checks its input', async () => {
  await giveMeals();
  const { agent } = await login('alexandra', 'eaterpass1');
  const v = (await agent.get('/api/state')).body.version;
  await agent.patch('/api/meals').set(H).send({ version: v, eaters: [], weeks: { '2026-12-14': { lunch: { p1: {} } } } }).expect(200);
  const plan = await store.getPlan();
  assert.equal(plan.state.eaters.length, 2);
  assert.equal(plan.state.weeks['2026-12-14'].lunch.p1.tue.starch, 'Pitta pocket');
  await agent.patch('/api/meals').set(H).send({ version: plan.version, weeks: { 'not-a-week': {} } }).expect(400);
  await agent.patch('/api/meals').set(H).send({ version: plan.version, weeks: { '2026-12-14': { dinners: { funday: {} } } } }).expect(400);
  await agent.put('/api/state').set(H).send({ version: plan.version, state: plan.state }).expect(403);
  await agent.get('/api/logins').expect(403);
});

test('two people saving at once: the second is told to reload', async () => {
  await giveMeals();
  const a = await login('alexandra', 'eaterpass1');
  const v = (await a.agent.get('/api/state')).body.version;
  await a.agent.patch('/api/meals').set(H).send({ version: v, favourites: [] }).expect(200);
  const stale = await a.agent.patch('/api/meals').set(H).send({ version: v, favourites: [] });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.conflict, true);
});

test('taking the tick away works straight away', async () => {
  await giveMeals();
  const a = await login('alexandra', 'eaterpass1');
  await a.agent.get('/api/state').expect(200);
  await giveMeals(false);
  const v = (await a.agent.get('/api/state')).body.version;
  await a.agent.patch('/api/meals').set(H).send({ version: v, favourites: [] }).expect(403);
});

test('they still pick only their own lunches', async () => {
  await giveMeals();
  const { agent } = await login('alexandra', 'eaterpass1');
  const r = await agent.post('/api/picks').set(H).send({ week: '2026-12-14', eater: 'p1', picks: { mon: { starch: 'Bagel', protein: 'Feta', veg: 'Spinach', fruit: 'Pear' }, tue: { starch: 'Sourdough sandwich', protein: 'Egg', veg: 'Rocket', fruit: 'Apple' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const plan = await store.getPlan();
  assert.equal(plan.state.weeks['2026-12-14'].lunch.p2.mon.starch, 'Bagel', 'saved to her own lunches, not p1');
  assert.equal(plan.state.weeks['2026-12-14'].lunch.p1.tue.starch, 'Pitta pocket');
});

test('they can also change shop sections and cupboard staples', async () => {
  await giveMeals();
  const { agent } = await login('alexandra', 'eaterpass1');
  const v = (await agent.get('/api/state')).body.version;
  await agent.patch('/api/meals').set(H).send({ version: v, sections: { hummus: 'dairy' }, staples: ['Salt'] }).expect(200);
  const s = (await agent.get('/api/state')).body.state;
  assert.deepEqual(s.sections, { hummus: 'dairy' });
  assert.deepEqual(s.staples, ['Salt']);
  await agent.patch('/api/meals').set(H).send({ version: v + 1, sections: { hummus: 'garden' } }).expect(400);
});
