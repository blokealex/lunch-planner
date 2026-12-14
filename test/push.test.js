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
import { isPushEndpoint, picksMessage } from '../lib/push.js';

const H = { 'X-Requested-With': 'fetch' };
const now = () => new Date(2026, 11, 14, 12);
let store, app, sent, failWith;

// Stands in for web-push: records what would be sent.
const fakePush = () => ({
  enabled: true, publicKey: 'test-public-key',
  send: async (device, payload) => { if (failWith) { const e = new Error('push failed'); e.statusCode = failWith; throw e; } sent.push({ endpoint: device.endpoint, payload }); }
});
const sub = n => ({ endpoint: `https://fcm.googleapis.com/fcm/send/device-${n}`, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } });
const huePicks = {
  tue: { starch: 'Pitta pocket', protein: 'Hummus', veg: 'Carrot sticks', fruit: 'Pear', dairy: 'Yoghurt pot' },
  wed: { starch: 'Pasta salad', protein: 'Ham', veg: 'Sweetcorn', fruit: 'Grapes', dairy: 'Cheese cubes' },
  thu: { starch: 'Oatcakes', protein: 'Chicken', veg: 'Cucumber sticks', fruit: 'Banana', dairy: 'Mini Babybel' }
};

beforeEach(async () => {
  sent = []; failWith = 0;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lp-push-'));
  store = createStore(dir);
  await store.saveUsers([
    { name: 'alex', role: 'parent', hash: await bcrypt.hash('parentpass', 4) },
    { name: 'alexandra', role: 'eater', hash: await bcrypt.hash('eaterpass1', 4) },
    { name: 'huey', role: 'child', hash: await bcrypt.hash('childpass1', 4) }
  ]);
  await store.updatePlan(cur => ({ ...cur.state, eaters: [newEater({ id: 'p1', name: 'Huey', login: 'huey' })] }));
  app = createApp({ store, secret: 'x'.repeat(40), now, push: fakePush() });
});

async function login(name, password) {
  const agent = request.agent(app);
  await agent.post('/login').set(H).send({ name, password });
  return agent;
}

test('only real push services are accepted as devices', async () => {
  assert.equal(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isPushEndpoint('https://web.push.apple.com/abc'), true);
  assert.equal(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'), true);
  assert.equal(isPushEndpoint('https://evil.example.com/fcm.googleapis.com'), false);
  assert.equal(isPushEndpoint('http://fcm.googleapis.com/x'), false);
  assert.equal(isPushEndpoint('https://fcm.googleapis.com.evil.com/x'), false);
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: { ...sub(1), endpoint: 'https://example.com/hook' } }).expect(400);
});

test('a planner who signs up hears when someone sends their lunches', async () => {
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1), label: 'iPhone' }).expect(200);
  await a.patch('/api/push/prefs').set(H).send({ picks: true }).expect(200);
  assert.equal((await a.get('/api/push')).body.devices, 1);
  const h = await login('huey', 'childpass1');
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: huePicks }).expect(200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, 'Huey picked their lunches');
  assert.match(sent[0].payload.body, /21 Dec: Tue pitta pocket & hummus, Wed pasta salad & ham, Thu oatcakes & chicken\./);
  // Sending again says "changed".
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: huePicks }).expect(200);
  assert.equal(sent[1].payload.title, 'Huey changed their lunches');
});

test('nobody hears unless they asked to, and refused picks notify nobody', async () => {
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1) }).expect(200);
  const h = await login('huey', 'childpass1');
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: huePicks }).expect(200);
  assert.equal(sent.length, 0, 'not opted in to picks');
  await a.patch('/api/push/prefs').set(H).send({ picks: true }).expect(200);
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: { tue: { ...huePicks.tue, protein: 'Peanut butter' } } }).expect(422);
  assert.equal(sent.length, 0, 'refused picks');
});

test('a login without meal planning can\'t ask to hear about picks', async () => {
  const h = await login('huey', 'childpass1');
  await h.patch('/api/push/prefs').set(H).send({ picks: true }).expect(403);
  assert.equal((await h.get('/api/push')).body.canHearPicks, false);
});

test('a failing push never fails the picks, and gone devices are tidied away', async () => {
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1) }).expect(200);
  await a.patch('/api/push/prefs').set(H).send({ picks: true }).expect(200);
  failWith = 410;
  const h = await login('huey', 'childpass1');
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: huePicks }).expect(200);
  assert.equal((await a.get('/api/push')).body.devices, 0);
  failWith = 500;
  await a.post('/api/push/devices').set(H).send({ subscription: sub(2) }).expect(200);
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: huePicks }).expect(200);
  assert.equal((await a.get('/api/push')).body.devices, 1, 'kept after a temporary failure');
});

test('turning a device off, and the test notification', async () => {
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1) }).expect(200);
  assert.equal((await a.post('/api/push/test').set(H)).body.reached, 1);
  await a.delete('/api/push/devices').set(H).send({ endpoint: sub(1).endpoint }).expect(200);
  assert.equal((await a.post('/api/push/test').set(H)).body.reached, 0);
});

test('the message reads well', () => {
  const m = picksMessage({ id: 'p2', name: 'Alexandra', days: ['mon'] }, '14 Dec', { mon: { starch: 'Bagel', protein: 'Feta' } }, false);
  assert.deepEqual(m, { title: 'Alexandra picked their lunches', body: 'For the week of 14 Dec: Mon bagel & feta.', tag: 'picks-p2' });
});

test('without keys, notifications are off and nothing breaks', async () => {
  const plain = createApp({ store, secret: 'x'.repeat(40), now });
  const a = request.agent(plain);
  await a.post('/login').set(H).send({ name: 'alex', password: 'parentpass' });
  assert.equal((await a.get('/api/push')).body.enabled, false);
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1) }).expect(503);
});

test('the Home Screen manifest and service worker are served', async () => {
  const m = await request(app).get('/manifest.webmanifest').expect(200);
  assert.equal(m.body.start_url, 'app');
  const w = await request(app).get('/sw.js').expect(200);
  assert.match(w.headers['content-type'], /javascript/);
});

test('saving day by day: planners hear once, when the week is done', async () => {
  const a = await login('alex', 'parentpass');
  await a.post('/api/push/devices').set(H).send({ subscription: sub(1) }).expect(200);
  await a.patch('/api/push/prefs').set(H).send({ picks: true }).expect(200);
  const h = await login('huey', 'childpass1');
  const one = await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: { tue: huePicks.tue } }).expect(200);
  assert.equal(one.body.complete, false);
  await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: { wed: huePicks.wed } }).expect(200);
  assert.equal(sent.length, 0, 'not yet');
  const last = await h.post('/api/picks').set(H).send({ week: '2026-12-21', picks: { thu: huePicks.thu } }).expect(200);
  assert.equal(last.body.complete, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.title, 'Huey picked their lunches');
});
