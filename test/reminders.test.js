import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dueReminders, runReminders, londonWall, reminderMessage } from '../lib/reminders.js';
import { createStore } from '../lib/store.js';
import { newEater } from '../lib/defaults.js';

const huey = (remind = {}) => ({ ...newEater({ id: 'p1', name: 'Huey', login: 'huey', days: ['tue', 'wed', 'thu'] }), remind: { on: true, day: 'sun', time: '17:00', nudge: false, ...remind } });
const plan = (eaters, picked = {}) => ({ eaters, picked, weeks: {} });
const kinds = due => due.map(d => `${d.login} ${d.week} ${d.kind}`);

test('Sunday 5pm: reminded about next week', () => {
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-12-20T17:00:00Z'))), ['huey 2026-12-21 week']);
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-12-20T16:59:00Z'))), [], 'not before');
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-12-21T06:00:00Z'))), [], 'not 13 hours late');
});

test('uses UK time, so British Summer Time is handled', () => {
  // 5 July 2026 is a Sunday; 5pm BST is 4pm UTC.
  assert.equal(londonWall(new Date('2026-07-05T16:00:00Z')).toISOString(), '2026-07-05T17:00:00.000Z');
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-07-05T16:05:00Z'))), ['huey 2026-07-06 week']);
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-07-05T15:55:00Z'))), []);
});

test('no reminder for a week already picked, already reminded, switched off, or with no lunch days', () => {
  const t = new Date('2026-12-20T17:30:00Z');
  assert.deepEqual(kinds(dueReminders(plan([huey()], { '2026-12-21': { p1: '2026-12-19T10:00:00Z' } }), {}, t)), []);
  assert.deepEqual(kinds(dueReminders(plan([huey()]), { 'p1:2026-12-21:week': '2026-12-20T17:00:00Z' }, t)), []);
  assert.deepEqual(kinds(dueReminders(plan([huey({ on: false })]), {}, t)), []);
  assert.deepEqual(kinds(dueReminders(plan([{ ...huey(), days: [] }]), {}, t)), []);
});

test('a different day and time', () => {
  const e = huey({ day: 'fri', time: '18:00' });
  assert.deepEqual(kinds(dueReminders(plan([e]), {}, new Date('2026-12-18T18:10:00Z'))), ['huey 2026-12-21 week']);
  assert.deepEqual(kinds(dueReminders(plan([e]), {}, new Date('2026-12-20T17:10:00Z'))), [], 'not on Sunday any more');
});

test('the Monday nudge is about this week, and only while lunch days are still to come', () => {
  const e = huey({ nudge: true });
  assert.deepEqual(kinds(dueReminders(plan([e]), {}, new Date('2026-12-14T07:10:00Z'))), ['huey 2026-12-14 nudge']);
  const fridayOnly = { ...e, days: ['mon'] };
  assert.deepEqual(kinds(dueReminders(plan([fridayOnly]), {}, new Date('2026-12-14T07:10:00Z'))), ['huey 2026-12-14 nudge'], 'Monday counts');
  assert.deepEqual(kinds(dueReminders(plan([huey()]), {}, new Date('2026-12-14T07:10:00Z'))), [], 'off by default');
});

test('a grown-up without a login name is found by name', () => {
  const a = { ...newEater({ id: 'p2', name: 'Alexandra', kind: 'adult', days: ['mon'] }) };
  assert.deepEqual(kinds(dueReminders(plan([a]), {}, new Date('2026-12-20T17:00:00Z'))), ['alexandra 2026-12-21 week']);
});

test('the messages', () => {
  assert.deepEqual(reminderMessage({ eater: { id: 'p1', name: 'Huey' }, week: '2026-12-21', kind: 'week' }),
    { title: 'Time to pick your lunches', body: 'Huey, choose your lunches for the week of 21 Dec.', tag: 'remind-p1', url: 'app#pick' });
});

test('runReminders sends once, however often it runs', async () => {
  const store = createStore(await fs.mkdtemp(path.join(os.tmpdir(), 'lp-rem-')));
  await store.updatePlan(cur => ({ ...cur.state, eaters: [huey()] }));
  await store.updatePush(p => { p.devices.huey = [{ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'p', auth: 'a' } }]; return p; });
  const sent = [];
  const push = { enabled: true, send: async (d, payload) => { sent.push(payload); } };
  const t = new Date('2026-12-20T17:00:00Z');
  assert.deepEqual(await runReminders(store, push, t), { due: 1, reached: 1 });
  assert.deepEqual(await runReminders(store, push, new Date('2026-12-20T18:00:00Z')), { due: 0, reached: 0 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, 'Time to pick your lunches');
  assert.deepEqual(await runReminders(store, { enabled: false }, t), { due: 0, reached: 0 }, 'does nothing without keys');
});
