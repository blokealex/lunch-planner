import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp, lunchShopping } from '../lib/app.js';
import { createStore } from '../lib/store.js';
import { newEater } from '../lib/defaults.js';
import { validatePicks, weekComplete } from '../public/rules.js';
import { dueReminders } from '../lib/reminders.js';

const H = { 'X-Requested-With': 'fetch' };
const now = () => new Date(2026, 11, 14, 12); // Monday 14 Dec 2026
const W = '2026-12-21';
const box = (starch, protein, veg = 'Carrot sticks', fruit = 'Pear', dairy = 'Yoghurt pot') => ({ starch, protein, veg, fruit, dairy });
let store, app;

beforeEach(async () => {
  store = createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'lp-skip-')));
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'huey', role: 'child', hash: await bcrypt.hash('childpass1', 4) }
  ]);
  await store.updatePlan(cur => ({ ...cur.state, eaters: [newEater({ id: 'p1', name: 'Huey', login: 'huey' })], weeks: { [W]: { skip: { p1: ['wed'] } } } }));
  app = createApp({ store, secret: 'x'.repeat(40), now });
});
const login = async (name, pw) => { const a = request.agent(app); await a.post('/login').set(H).send({ name, password: pw }); return a; };

test('rules: a single day can be checked, limits count days saved before', () => {
  const e = newEater({ days: ['tue', 'wed', 'thu'] });
  assert.equal(validatePicks(e, { tue: box('Pitta pocket', 'Hummus') }).ok, true);
  const r = validatePicks(e, { thu: box('Pitta pocket', 'Ham') }, { existing: { tue: box('Pitta pocket', 'Hummus'), wed: box('Pitta pocket', 'Chicken') } });
  assert.match(r.errors.join(), /"pitta pocket" is picked 3 times/);
  assert.match(validatePicks(e, { wed: box('Oatcakes', 'Ham') }, { skip: ['wed'] }).errors.join(), /no packed lunch is needed/);
  assert.equal(weekComplete(e, { tue: box('A', 'B'), thu: box('C', 'D') }, ['wed']), true);
  assert.equal(weekComplete(e, { tue: box('A', 'B') }, ['wed']), false);
});

test('a child sees skipped days, can\'t pick them, and finishes the week without them', async () => {
  const h = await login('huey', 'childpass1');
  const s = (await h.get('/api/state')).body.state;
  assert.deepEqual(s.weeks[W].skip.p1, ['wed']);
  await h.post('/api/picks').set(H).send({ week: W, picks: { wed: box('Oatcakes', 'Ham') } }).expect(422);
  const a = await h.post('/api/picks').set(H).send({ week: W, picks: { tue: box('Pitta pocket', 'Hummus') } }).expect(200);
  assert.equal(a.body.complete, false);
  const b = await h.post('/api/picks').set(H).send({ week: W, picks: { thu: box('Oatcakes', 'Ham', 'Sweetcorn', 'Grapes', 'Cheese cubes') } }).expect(200);
  assert.equal(b.body.complete, true);
  const plan = await store.getPlan();
  assert.ok(plan.state.picked[W].p1);
  assert.equal(plan.state.weeks[W].lunch.p1.tue.starch, 'Pitta pocket', 'earlier day kept');
});

test('a child can\'t change which days are skipped', async () => {
  const h = await login('huey', 'childpass1');
  await h.put('/api/state').set(H).send({ version: 1, state: {} }).expect(403);
});

test('grown-ups save skipped days with the plan, and they\'re checked', async () => {
  const a = await login('alex', 'parentpass');
  const s = (await a.get('/api/state')).body;
  const state = structuredClone(s.state); state.weeks[W].skip.p1 = ['wed', 'thu'];
  await a.put('/api/state').set(H).send({ version: s.version, state }).expect(200);
  state.weeks[W].skip.p1 = ['caturday'];
  await a.put('/api/state').set(H).send({ version: s.version + 1, state }).expect(400);
});

test('skipped days leave the shopping list, and a fully skipped week gets no reminder', () => {
  const huey = newEater({ id: 'p1', name: 'Huey', login: 'huey', days: ['tue', 'wed'] });
  const state = { eaters: [huey], picked: {}, weeks: { [W]: { skip: { p1: ['wed'] }, lunch: { p1: { tue: { starch: 'Bagel' }, wed: { starch: 'Wrap' } } } } } };
  assert.deepEqual(lunchShopping(state, W), ['Bagels'], 'Bagel is bought as bagels; Wednesday skipped');
  const sunday = new Date('2026-12-20T17:05:00Z');
  assert.equal(dueReminders(state, {}, sunday).length, 1);
  state.weeks[W].skip.p1 = ['tue', 'wed'];
  assert.equal(dueReminders(state, {}, sunday).length, 0);
});
