// Lunchbox rules shared by the browser and the server.
// The browser uses them to grey out choices; the server uses them to refuse a week that breaks them.

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const SCHOOL_DAYS = DAYS.slice(0, 5);

// NHS Healthier Families: one item from each of these five groups.
export const NEED = ['starch', 'protein', 'veg', 'fruit', 'dairy'];
export const GROUPS = [...NEED, 'extra'];

export const NUT = /\b(nuts?|peanuts?|almonds?|cashews?|hazelnuts?|walnuts?|pecans?|pistachios?|nutella|satay|praline|marzipan)\b/i;
export const TREAT = /crisp|chocolate|sweets|biscuit|(?<!rice |oat)cake|cookie|doughnut|brownie|muffin|haribo|flapjack/i;

export const isTreat = v => TREAT.test(v || '');
/** Groups this person must pick every day: their own list, or all five NHS groups. */
export const requiredOf = s => (Array.isArray(s?.required) && s.required.length ? NEED.filter(g => s.required.includes(g)) : NEED);
export const hasNuts = v => NUT.test(v || '');

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Choices the picker offers for one group, with the nut-free rule applied. */
export function menuFor(settings, group) {
  return (settings.menu?.[group] || []).filter(o => String(o).trim() && !(settings.nutFree && hasNuts(o)));
}

/**
 * Checks picks for one or more days of a week against the person's settings.
 * settings: one lunch eater: { days, menu, nutFree, treats, maxRep, required }
 *   required: the groups that must be picked every day (defaults to all five NHS groups)
 * picks: { tue: { starch, protein, veg, fruit, dairy, extra? }, ... }: any of their lunch days,
 *   so a week can be saved a day at a time.
 * opts.skip: days with no packed lunch this week. opts.existing: boxes already saved this week,
 *   which count towards the treat and repeat limits.
 * Returns { ok, errors, clean } where clean holds the menu's own spelling of each choice.
 */
export function validatePicks(settings, picks, { skip = [], existing = {} } = {}) {
  const errors = [];
  const clean = {};
  const days = activeDays(settings, skip);
  const required = requiredOf(settings);
  if (!picks || typeof picks !== 'object' || Array.isArray(picks) || !Object.keys(picks).length) return { ok: false, errors: ['No lunches were sent.'], clean };

  for (const d of Object.keys(picks)) {
    if (!days.includes(d)) { errors.push(skip.includes(d) ? `${d}: no packed lunch is needed that day.` : `${d} is not a packed-lunch day.`); continue; }
    const box = picks[d];
    if (!box || typeof box !== 'object') { errors.push(`${d}: no lunchbox picked.`); continue; }
    clean[d] = {};
    for (const g of GROUPS) {
      const v = typeof box[g] === 'string' ? box[g].trim() : '';
      if (!v) {
        if (required.includes(g)) errors.push(`${d}: pick ${g}.`);
        continue;
      }
      const match = menuFor(settings, g).find(o => same(o, v));
      if (!match) { errors.push(`${d}: "${v}" is not on the ${g} menu.`); continue; }
      clean[d][g] = match;
    }
  }

  // Limits count the whole week: what's being saved now, plus days saved before.
  const week = Object.fromEntries(days.map(d => [d, clean[d] || existing[d] || {}]));
  const treats = days.filter(d => isTreat(week[d].extra)).length;
  if (treats > (settings.treats ?? 1)) errors.push(`Too many treats: ${treats} picked, ${settings.treats ?? 1} allowed.`);

  const maxRep = settings.maxRep ?? 2;
  for (const g of GROUPS) {
    const counts = new Map();
    for (const d of days) {
      const v = week[d][g];
      if (v) counts.set(v.toLowerCase(), (counts.get(v.toLowerCase()) || 0) + 1);
    }
    for (const [v, n] of counts) if (n > maxRep) errors.push(`"${v}" is picked ${n} times; the limit is ${maxRep}.`);
  }

  return { ok: errors.length === 0, errors, clean };
}

/** Their lunch days this week, leaving out days with no packed lunch. */
export const activeDays = (settings, skip = []) => (settings.days || []).filter(d => !skip.includes(d));

/** True when every remaining lunch day this week has all the required groups. */
export function weekComplete(settings, boxes = {}, skip = []) {
  const required = requiredOf(settings);
  return activeDays(settings, skip).every(d => required.every(g => String(boxes[d]?.[g] || '').trim()));
}

/**
 * Why a choice is not available on a given day right now ('' when it is).
 * week: that week's kid boxes, keyed by day.
 */
export function blockedReason(settings, week, day, group, option) {
  const others = (settings.days || []).filter(d => d !== day);
  const uses = others.filter(d => same(week[d]?.[group], option)).length;
  if (uses >= (settings.maxRep ?? 2)) return 'Had enough this week';
  if (group === 'extra' && isTreat(option)) {
    const used = others.filter(d => isTreat(week[d]?.extra)).length;
    if (used >= (settings.treats ?? 1)) return settings.treats ? 'Treat already picked' : 'Not this week';
  }
  return '';
}

// Dates are local calendar dates written YYYY-MM-DD; weeks are keyed by their Monday.
const pad = n => String(n).padStart(2, '0');
export const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const shiftKey = (k, days) => { const d = fromKey(k); d.setDate(d.getDate() + days); return dateKey(d); };
export const isWeekKey = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && dateKey(fromKey(k)) === k && fromKey(k).getDay() === 1;
