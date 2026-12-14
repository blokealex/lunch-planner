// Weekly reminders to pick lunches, sent as web push notifications.
//
// Each lunch eater has a remind setting: { on, day, time, nudge }.
//   on     reminders at all (default on: only devices that signed up ever get them)
//   day    which day to remind about NEXT week's lunches (default Sunday)
//   time   at what time, on the hour, UK time (default 17:00)
//   nudge  also remind on Monday at 07:00 about THIS week, if they still haven't picked
// Nobody is reminded about a week they've already sent. Each reminder goes at most once.
//
// runReminders() is meant to run every hour: from a Netlify scheduled function, or a timer in
// server.js. All times are Europe/London wall-clock times, so the clocks changing doesn't move them.
import { DAYS } from '../public/rules.js';
import { migrate, DEFAULT_REMIND } from './defaults.js';
import { notify } from './push.js';

const HOUR = 3600 * 1000;
const WINDOW = 12 * HOUR; // a run that's late by up to this much still sends; after that, skip it

/** The UK wall-clock time of an instant, as a UTC Date (so plain arithmetic works on it). */
export function londonWall(instant) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(instant).map(p => [p.type, p.value]));
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute));
}
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d, n) => new Date(d.getTime() + n * 24 * HOUR);
const at = (monday, dayIndex, time) => { const [h, m] = String(time).split(':').map(Number); return new Date(monday.getTime() + dayIndex * 24 * HOUR + (h || 0) * HOUR + (m || 0) * 60000); };
const loginOf = e => (e.login || (e.name || '').trim()).toLowerCase();

/** Which reminders are due now. sent: { key: isoTime } of reminders already sent. */
export function dueReminders(state, sent, now = new Date()) {
  const wall = londonWall(now);
  const today = (wall.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() - today));
  const thisWeek = keyOf(monday), nextWeek = keyOf(addDays(monday, 7));
  const due = [];
  for (const e of state.eaters || []) {
    const r = { ...DEFAULT_REMIND, ...(e.remind || {}) };
    const login = loginOf(e);
    if (!r.on || !login || !e.days?.length) continue;
    const consider = (week, kind, when) => {
      const key = `${e.id}:${week}:${kind}`;
      const skip = state.weeks?.[week]?.skip?.[e.id] || [];
      const needed = e.days.some(d => !skip.includes(d)); // every lunch day skipped: nothing to pick
      if (needed && wall >= when && wall - when < WINDOW && !state.picked?.[week]?.[e.id] && !sent[key]) due.push({ eater: e, login, week, kind, key });
    };
    consider(nextWeek, 'week', at(monday, DAYS.indexOf(r.day), r.time));
    // The Monday-morning nudge only makes sense while some of this week's lunch days are still to come.
    if (r.nudge && Math.max(...e.days.map(d => DAYS.indexOf(d))) >= today) consider(thisWeek, 'nudge', at(monday, 0, '07:00'));
  }
  return due;
}

export function reminderMessage({ eater, week, kind }) {
  const label = new Date(week + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const hi = eater.name ? `${eater.name}, ` : '';
  return kind === 'nudge'
    ? { title: 'Lunches for this week', body: `${hi}you haven't picked your lunches for this week yet.`, tag: `remind-${eater.id}`, url: 'app#pick' }
    : { title: 'Time to pick your lunches', body: `${hi}choose your lunches for the week of ${label}.`, tag: `remind-${eater.id}`, url: 'app#pick' };
}

/** Sends whatever is due. Safe to run as often as you like: each reminder goes once. */
export async function runReminders(store, push, now = new Date()) {
  if (!push?.enabled) return { due: 0, reached: 0 };
  const plan = await store.getPlan();
  const state = migrate(plan.state);
  const { sent } = await store.getReminders();
  const due = dueReminders(state, sent || {}, now);
  if (!due.length) return { due: 0, reached: 0 };
  // Mark them sent first, so a second run at the same moment can't send them again.
  await store.updateReminders(r => {
    const keep = Object.fromEntries(Object.entries(r.sent || {}).filter(([, t]) => now - new Date(t) < 35 * 24 * HOUR));
    for (const d of due) keep[d.key] = now.toISOString();
    return { sent: keep };
  });
  let reached = 0;
  for (const d of due) reached += await notify(store, push, [d.login], reminderMessage(d));
  return { due: due.length, reached };
}
