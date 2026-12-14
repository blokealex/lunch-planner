// Logins, sessions and login rate limiting.
//
// Two places hold logins:
//   - the app's own list (store.getLogins), managed by grown-ups on the Logins tab;
//   - the fallback list (store.getUsers): LUNCH_USERS on Netlify, or users.json when self-hosted.
// A login can be in either or both. Its password works if it matches either hash, so the fallback
// is a way back in if a password set in the app is forgotten. The app's record decides the role
// when it has one.
//
// Sessions: each login has a session token ('' until first changed). The cookie carries it, and
// every request checks it still matches. Setting a password, "log out everywhere" and removing a
// login all pick a new token, which ends every older session.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const ROLES = ['parent', 'child', 'eater'];
export const MIN_PASSWORD = 10;
export const NAME_RE = /^[a-z0-9._-]{1,40}$/;

const newToken = () => crypto.randomBytes(12).toString('base64url');
const norm = n => String(n || '').trim().toLowerCase();

/** One effective login from the app record and the fallback entry for the same name. */
function combine(name, app, fb) {
  const role = app?.role || fb?.role;
  const hashes = [app?.hash, fb?.hash].filter(h => typeof h === 'string' && h.startsWith('$2'));
  if (!ROLES.includes(role) || !hashes.length) return null;
  // meals: may edit family dinners, the shopping list and favourites. Always true for planners.
  return { name, role, hashes, token: app?.token || '', meals: role === 'parent' || !!app?.meals, inApp: !!app?.hash, inSetting: !!fb?.hash };
}

/** All logins that can sign in, merged. */
export function mergeLogins(appList, fallbackList) {
  const names = new Set([...appList, ...fallbackList].map(u => norm(u.name)).filter(Boolean));
  return [...names].sort().map(n => combine(n, appList.find(u => norm(u.name) === n), fallbackList.find(u => norm(u.name) === n))).filter(Boolean);
}

export async function findLogin(store, name) {
  const n = norm(name);
  const [app, fb] = await Promise.all([store.getLogins(), store.getUsers()]);
  return combine(n, app.find(u => norm(u.name) === n), fb.find(u => norm(u.name) === n));
}

// Compared against when the name is unknown, so a wrong name takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

/** The login if the password matches, otherwise null. Always does at least one bcrypt compare. */
export async function checkPassword(store, name, password) {
  const login = await findLogin(store, name);
  if (!login) { await bcrypt.compare(password, DUMMY_HASH); return null; }
  for (const h of login.hashes) if (await bcrypt.compare(password, h)) return login;
  return null;
}

// ---------- rate limiting ----------
// Failed logins are kept in the shared store, so the limit holds however many copies of the
// app are running. Counted per login name and per address, over a rolling window.
export const LIMITS = { windowMs: 15 * 60 * 1000, perName: 10, perAddress: 30, maxKeys: 2000 };

const recent = (list, now) => (list || []).filter(t => now - t < LIMITS.windowMs);

export async function isThrottled(store, name, ip, now = Date.now()) {
  const t = await store.getThrottle();
  return recent(t['n:' + norm(name)], now).length >= LIMITS.perName || recent(t['a:' + ip], now).length >= LIMITS.perAddress;
}

export function recordFailure(store, name, ip, now = Date.now()) {
  return store.updateThrottle(t => {
    const out = {};
    for (const [k, v] of Object.entries(t)) { const r = recent(v, now); if (r.length) out[k] = r; }
    for (const k of ['n:' + norm(name), 'a:' + ip]) out[k] = [...(out[k] || []), now].slice(-50);
    // Keep the document small even under a spray of made-up names: drop the stalest keys.
    const keys = Object.keys(out);
    if (keys.length > LIMITS.maxKeys) keys.sort((a, b) => Math.max(...out[a]) - Math.max(...out[b])).slice(0, keys.length - LIMITS.maxKeys).forEach(k => delete out[k]);
    return out;
  });
}

export async function clearFailures(store, name) {
  const key = 'n:' + norm(name);
  if (!(await store.getThrottle())[key]) return; // most logins: no write needed
  await store.updateThrottle(t => { const { [key]: _, ...rest } = t; return rest; });
}

// ---------- managing logins (grown-ups only) ----------
export class LoginError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

/** Changes the app's login list, refusing anything that would leave no grown-up able to sign in. */
async function changeLogins(store, fn) {
  const fallback = await store.getUsers();
  return store.updateLogins(async list => {
    const next = await fn(structuredClone(list));
    if (!mergeLogins(next, fallback).some(l => l.role === 'parent')) throw new LoginError('There must always be at least one login that runs the planner.');
    return next;
  });
}

export async function listLogins(store) {
  const [app, fb] = await Promise.all([store.getLogins(), store.getUsers()]);
  return mergeLogins(app, fb).map(({ name, role, meals, inApp, inSetting }) => ({ name, role, meals, inApp, inSetting }));
}

export async function addLogin(store, { name, role, password }) {
  const n = norm(name);
  if (!NAME_RE.test(n)) throw new LoginError('Use letters, numbers, dots, dashes or underscores for the login name, with no spaces.');
  if (!ROLES.includes(role)) throw new LoginError('Choose what this login is for.');
  if (String(password || '').length < MIN_PASSWORD) throw new LoginError(`Use at least ${MIN_PASSWORD} characters for the password.`);
  const hash = await bcrypt.hash(String(password), 12);
  await changeLogins(store, list => {
    const cur = list.find(u => u.name === n);
    if (cur?.hash) throw new LoginError('That login already exists. Set a new password for it instead.', 409);
    const rec = { ...(cur || {}), name: n, role, hash, token: newToken(), updatedAt: new Date().toISOString() };
    return [...list.filter(u => u.name !== n), rec];
  });
}

/** changes: { password?, role?, meals?, signOut? }. Returns the login's new session token. */
export async function updateLogin(store, name, changes) {
  const n = norm(name);
  if (!(await findLogin(store, n))) throw new LoginError('There is no login with that name.', 404);
  if (changes.role !== undefined && !ROLES.includes(changes.role)) throw new LoginError('Choose what this login is for.');
  if (changes.password !== undefined && String(changes.password).length < MIN_PASSWORD) throw new LoginError(`Use at least ${MIN_PASSWORD} characters for the password.`);
  const hash = changes.password !== undefined ? await bcrypt.hash(String(changes.password), 12) : null;
  let token;
  await changeLogins(store, list => {
    const rec = { ...(list.find(u => u.name === n) || { name: n }) };
    if (hash) rec.hash = hash;
    if (changes.role !== undefined) rec.role = changes.role;
    if (changes.meals !== undefined) rec.meals = !!changes.meals;
    if (hash || changes.signOut) rec.token = newToken();
    rec.updatedAt = new Date().toISOString();
    token = rec.token || '';
    return [...list.filter(u => u.name !== n), rec];
  });
  return token;
}

/** Removes the app's record. A login also in the fallback setting keeps working from there, signed out. */
export async function removeLogin(store, name) {
  const n = norm(name);
  const inSetting = (await store.getUsers()).some(u => norm(u.name) === n);
  await changeLogins(store, list => {
    const rest = list.filter(u => u.name !== n);
    // Keep a bare record with a fresh token, so sessions from before the removal stay ended.
    return inSetting ? [...rest, { name: n, token: newToken(), updatedAt: new Date().toISOString() }] : rest;
  });
  return { stillWorks: inSetting };
}
