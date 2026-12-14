import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieSession from 'cookie-session';
import helmet from 'helmet';
import { validatePicks, weekComplete, isWeekKey, mondayOf, dateKey, fromKey, DAYS, GROUPS, NEED } from '../public/rules.js';
import { migrate } from './defaults.js';
import { lunchLines, SECTION_IDS } from '../public/shopping.js';
import { createPush, cleanSubscription, addDevice, removeDevice, setPrefs, notify, picksMessage } from './push.js';
import { ROLES, MIN_PASSWORD, LoginError, findLogin, checkPassword, isThrottled, recordFailure, clearFailures, listLogins, addLogin, updateLogin, removeLogin } from './auth.js';

export { ROLES };

// The app can run on its own (server.js) or be mounted inside another Express site:
//   site.use('/lunch', createApp({...}))  — every link and fetch in the pages is relative.
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Roles: 'parent' plans everything; 'child' and 'eater' (a grown-up who only picks their own
// lunches) see just their own picker, matched to a lunch eater by login name.
const isPicker = role => role === 'child' || role === 'eater';
/** The lunch eater a picker login belongs to: by login name, or by name when no login name is set. */
const eaterFor = (s, uid) => s.eaters.find(e => e.login && e.login.toLowerCase() === uid)
  || s.eaters.find(e => !e.login && (e.name || '').trim().toLowerCase() === uid);

/** Light shape check on a whole plan sent by a parent. Returns an error message or ''. */
export function checkState(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return 'Plan must be an object.';
  if (!Array.isArray(s.eaters)) return 'The list of people is missing.';
  const ids = new Set();
  for (const e of s.eaters) {
    if (!e || typeof e.id !== 'string' || !e.id || ids.has(e.id)) return 'Each person needs a unique id.';
    ids.add(e.id);
    if (!['child', 'adult'].includes(e.kind)) return 'Each person is a child or a grown-up.';
    if (!Array.isArray(e.days) || !e.days.every(d => DAYS.slice(0, 5).includes(d))) return 'Lunch days must be weekdays.';
    if (!e.menu || typeof e.menu !== 'object' || !GROUPS.every(g => Array.isArray(e.menu[g]) && e.menu[g].every(v => typeof v === 'string' && v.length <= 80))) return 'A menu is malformed.';
    if (!Number.isInteger(e.treats) || e.treats < 0 || e.treats > 5) return 'Treats per week must be 0 to 5.';
    if (!Number.isInteger(e.maxRep) || e.maxRep < 1 || e.maxRep > 5) return 'Repeat limit must be 1 to 5.';
    if (!Array.isArray(e.required) || !e.required.every(g => NEED.includes(g))) return 'Required food groups are malformed.';
    if (e.remind !== undefined && !(e.remind && typeof e.remind === 'object' && typeof e.remind.on === 'boolean' && DAYS.includes(e.remind.day) && /^([01]\d|2[0-3]):00$/.test(e.remind.time) && typeof e.remind.nudge === 'boolean')) return 'Reminder settings are malformed.';
  }
  if (!s.weeks || typeof s.weeks !== 'object' || !Object.keys(s.weeks).every(isWeekKey)) return 'Weeks are malformed.';
  for (const w of Object.values(s.weeks)) {
    if (w?.skip !== undefined && !(w.skip && typeof w.skip === 'object' && Object.values(w.skip).every(l => Array.isArray(l) && l.every(d => DAYS.slice(0, 5).includes(d))))) return 'Skipped days are malformed.';
  }
  if (!Array.isArray(s.favourites)) return 'Favourites must be a list.';
  const meals = checkMeals({ sections: s.sections, staples: s.staples });
  if (meals) return meals;
  if (s.itemIngredients !== undefined && !(s.itemIngredients && typeof s.itemIngredients === 'object' && Object.values(s.itemIngredients).every(l => Array.isArray(l) && l.length <= 20 && l.every(v => typeof v === 'string' && v.length <= 120)))) return 'Lunch ingredients are malformed.';
  return '';
}

/** What a picker needs, and nothing else: their own settings and their own next week. */
function pickerView(s, eater, weeks) {
  return {
    eaters: [eater],
    picked: Object.fromEntries(weeks.map(w => [w, { [eater.id]: s.picked?.[w]?.[eater.id] || null }])),
    weeks: Object.fromEntries(weeks.map(w => [w, { lunch: { [eater.id]: s.weeks?.[w]?.lunch?.[eater.id] || {} }, skip: { [eater.id]: s.weeks?.[w]?.skip?.[eater.id] || [] } }]))
  };
}

/** Every ingredient line for a week's lunches (see public/shopping.js), for people who can't see the lunches themselves. */
export const lunchShopping = lunchLines;

/** The family-meals part of the plan: dinners, shopping list and favourites, for every week. */
function mealsView(s) {
  const weeks = {};
  for (const [k, w] of Object.entries(s.weeks || {})) weeks[k] = { dinners: w.dinners || {}, got: w.got || [], more: w.more || [], lunchItems: lunchShopping(s, k) };
  return { favourites: s.favourites || [], sections: s.sections || {}, staples: s.staples, weeks };
}

/** Checks a meals-only change from someone who can plan family meals. Returns an error message or ''. */
export function checkMeals(body) {
  const str = (v, n) => typeof v === 'string' && v.length <= n;
  if (!body || typeof body !== 'object') return 'Nothing to save.';
  const okSections = v => v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, id]) => str(k, 120) && SECTION_IDS.includes(id));
  const okList = (v, n, len) => Array.isArray(v) && v.length <= n && v.every(x => str(x, len));
  if (body.sections !== undefined && !okSections(body.sections)) return 'Shop sections are malformed.';
  if (body.staples !== undefined && !okList(body.staples, 200, 120)) return 'Cupboard staples are malformed.';
  if (body.favourites !== undefined && !(Array.isArray(body.favourites) && body.favourites.every(f => f && str(f.name ?? '', 120) && str(f.ingr ?? '', 4000)))) return 'Favourites are malformed.';
  if (body.weeks !== undefined) {
    if (typeof body.weeks !== 'object' || Array.isArray(body.weeks)) return 'Weeks are malformed.';
    for (const [k, w] of Object.entries(body.weeks)) {
      if (!isWeekKey(k) || !w || typeof w !== 'object') return 'Weeks are malformed.';
      if (w.dinners !== undefined && (typeof w.dinners !== 'object' || !Object.entries(w.dinners).every(([d, m]) => DAYS.includes(d) && m && typeof m === 'object' && str(m.meal ?? '', 200) && str(m.ingr ?? '', 4000) && (m.extra === undefined || typeof m.extra === 'boolean')))) return 'Dinners are malformed.';
      for (const f of ['got', 'more']) if (w[f] !== undefined && !(Array.isArray(w[f]) && w[f].every(v => str(v, 200)))) return 'The shopping list is malformed.';
    }
  }
  return '';
}

const weekLabel = k => fromKey(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function createApp({ store, secret, secureCookies = false, now = () => new Date(), push = createPush() }) {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    contentSecurityPolicy: { directives: { 'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], 'font-src': ["'self'", 'https://fonts.gstatic.com'] } }
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieSession({ name: 'lp', keys: [secret], maxAge: 30 * 24 * 3600 * 1000, httpOnly: true, sameSite: 'strict', secure: secureCookies }));

  // State-changing API calls must come from our own pages' fetch(), not a cross-site form.
  const sameOrigin = (req, res, next) => (req.get('X-Requested-With') === 'fetch' ? next() : res.status(403).json({ error: 'Bad request origin.' }));
  // Every request re-reads the login, so a removed login, a changed role or a new session token
  // (password reset, "log out everywhere") takes effect at once.
  const signedIn = async (req, res, next) => {
    try {
      const login = req.session?.uid ? await findLogin(store, req.session.uid) : null;
      if (login && (req.session.t || '') === login.token) { req.user = { name: login.name, role: login.role, meals: login.meals }; return next(); }
      req.session = null;
      return req.path.startsWith('/api/') ? res.status(401).json({ error: 'Please log in.' }) : res.redirect(req.baseUrl + '/login');
    } catch (e) { next(e); }
  };
  const parentOnly = (req, res, next) => (req.user.role === 'parent' ? next() : res.status(403).json({ error: 'Grown-ups only.' }));
  const mealsOnly = (req, res, next) => (req.user.meals ? next() : res.status(403).json({ error: 'Only people who plan the family meals can change these.' }));
  // Pickers can plan this week (for the days still to come) or next week.
  const thisWeek = () => dateKey(mondayOf(now()));
  const nextWeek = () => { const m = mondayOf(now()); m.setDate(m.getDate() + 7); return dateKey(m); };

  // Every read goes through migrate(), so plans saved by older versions keep working.
  async function firstChildLogin() { return (await listLogins(store)).find(u => u.role === 'child')?.name || ''; }
  async function loadPlan() {
    const plan = await store.getPlan();
    return { ...plan, state: migrate(plan.state, await firstChildLogin()) };
  }
  const update = async fn => { const login = await firstChildLogin(); return store.updatePlan(cur => fn({ ...cur, state: migrate(cur.state, login) })); };

  app.use('/assets', express.static(path.join(root, 'public'), { index: false, maxAge: '1h' }));

  // For adding the planner to a Home Screen, and for notifications. Both live at the planner's root so
  // they cover all of it (e.g. /lunch/).
  app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.type('application/javascript').sendFile(path.join(root, 'public', 'sw.js')); });
  app.get('/manifest.webmanifest', (req, res) => {
    res.type('application/manifest+json').json({
      name: 'Family meal planner', short_name: 'Meals', start_url: 'app', scope: './', display: 'standalone',
      background_color: '#ffffff', theme_color: '#d43a25',
      icons: [
        { src: 'assets/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'assets/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'assets/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    });
  });

  app.get('/', (req, res) => res.redirect(req.baseUrl + (req.session?.uid ? '/app' : '/login')));
  app.get('/login', (req, res) => res.sendFile(path.join(root, 'views', 'login.html')));
  app.post('/login', sameOrigin, async (req, res) => {
    const name = String(req.body?.name || '').trim().toLowerCase().slice(0, 80), password = String(req.body?.password || '').slice(0, 200);
    const ip = req.ip || 'unknown';
    if (await isThrottled(store, name, ip)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes and try again.' });
    const login = await checkPassword(store, name, password);
    if (!login) { await recordFailure(store, name, ip); return res.status(401).json({ error: 'That name and password don\'t match.' }); }
    await clearFailures(store, name);
    req.session = { uid: login.name, t: login.token };
    res.json({ role: login.role, go: isPicker(login.role) && !login.meals ? 'app#pick' : 'app' });
  });
  app.post('/logout', sameOrigin, (req, res) => { req.session = null; res.json({ ok: true }); });

  app.get('/app', signedIn, (req, res) => res.sendFile(path.join(root, 'views', 'app.html')));
  app.get('/api/me', signedIn, (req, res) => res.json({ name: req.user.name, role: req.user.role, meals: req.user.meals, minPassword: MIN_PASSWORD, thisWeek: thisWeek(), nextWeek: nextWeek() }));

  app.get('/api/state', signedIn, async (req, res) => {
    const plan = await loadPlan();
    res.set('Cache-Control', 'no-store');
    if (req.user.role === 'parent') return res.json(plan);
    const eater = eaterFor(plan.state, req.user.name);
    if (!eater && !req.user.meals) return res.status(404).json({ error: 'No lunches are set up for your login yet. Ask whoever plans the meals to add you on the Lunchboxes tab, with your login name.' });
    const own = eater ? pickerView(plan.state, eater, [thisWeek(), nextWeek()]) : { eaters: [], picked: {}, weeks: {} };
    if (!req.user.meals) return res.json({ version: plan.version, state: own });
    // Someone who plans family meals also gets every week's dinners, shopping list and favourites.
    const meals = mealsView(plan.state);
    for (const [k, w] of Object.entries(meals.weeks)) own.weeks[k] = { ...(own.weeks[k] || {}), ...w };
    res.json({ version: plan.version, state: { ...own, favourites: meals.favourites, sections: meals.sections, staples: meals.staples } });
  });

  app.put('/api/state', signedIn, parentOnly, sameOrigin, async (req, res) => {
    const { version, state } = req.body || {};
    const problem = checkState(state);
    if (problem) return res.status(400).json({ error: problem });
    try {
      const plan = await update(cur => {
        if (cur.version !== version) { const e = new Error('conflict'); e.current = cur; throw e; }
        return state;
      });
      res.json({ version: plan.version });
    } catch (e) {
      if (e.message === 'conflict') return res.status(409).json({ error: 'Someone else saved first.', ...e.current });
      throw e;
    }
  });

  // Family meals only: dinners, the shopping list and favourites. Everything else is left alone.
  app.patch('/api/meals', signedIn, mealsOnly, sameOrigin, async (req, res) => {
    const problem = checkMeals(req.body);
    if (problem) return res.status(400).json({ error: problem });
    const { version, weeks, favourites, sections, staples } = req.body;
    try {
      const plan = await update(cur => {
        if (cur.version !== version) throw new Error('conflict');
        const s = cur.state;
        for (const [k, w] of Object.entries(weeks || {})) {
          const t = (s.weeks[k] ||= {});
          for (const f of ['dinners', 'got', 'more']) if (w[f] !== undefined) t[f] = w[f];
        }
        if (favourites !== undefined) s.favourites = favourites.map(f => ({ name: f.name || '', ingr: f.ingr || '' }));
        if (sections !== undefined) s.sections = sections;
        if (staples !== undefined) s.staples = staples;
        return s;
      });
      res.json({ version: plan.version });
    } catch (e) {
      if (e.message === 'conflict') return res.status(409).json({ error: 'Someone else saved first.', conflict: true });
      throw e;
    }
  });

  // Saving picks, for one day or several: the server re-checks every rule before anything is saved.
  // Skipped days can't be picked; the treat and repeat limits count days saved earlier in the week.
  // The week counts as picked (and planners are told) once every remaining day is saved.
  // Pickers can only send their own lunches for this week or next week; a parent may send for anyone (eater in the body).
  app.post('/api/picks', signedIn, sameOrigin, async (req, res) => {
    const { week, picks } = req.body || {};
    if (!isWeekKey(week)) return res.status(400).json({ errors: ['That week is not valid.'] });
    if (isPicker(req.user.role) && ![thisWeek(), nextWeek()].includes(week)) return res.status(400).json({ errors: ['You can only plan this week or next week.'] });
    let result, missing = false, eaterSent = null, updated = false, complete = false;
    try {
      const plan = await update(cur => {
        const s = cur.state;
        const eater = isPicker(req.user.role)
          ? eaterFor(s, req.user.name)
          : s.eaters.find(e => e.id === req.body?.eater);
        if (!eater) { missing = true; throw new Error('invalid'); }
        const w = (s.weeks[week] ||= {});
        const skip = w.skip?.[eater.id] || [], existing = w.lunch?.[eater.id] || {};
        result = validatePicks(eater, picks, { skip, existing });
        if (!result.ok) throw new Error('invalid');
        updated = !!s.picked?.[week]?.[eater.id];
        w.lunch = { ...(w.lunch || {}), [eater.id]: { ...existing, ...result.clean } };
        complete = weekComplete(eater, w.lunch[eater.id], skip);
        if (complete) {
          eaterSent = eater;
          s.picked = { ...(s.picked || {}), [week]: { ...(s.picked?.[week] || {}), [eater.id]: new Date().toISOString() } };
        }
        return s;
      });
      // Tell whoever asked to hear about picks. After saving, and never failing the picks.
      if (eaterSent) await notifyPicks(req.user.name, eaterSent, week, plan.state, updated).catch(err => console.error('Picks notification failed:', err.message));
      res.json({ ok: true, version: plan.version, complete });
    } catch (e) {
      if (e.message === 'invalid') return res.status(missing ? 404 : 422).json({ errors: missing ? ['No lunches are set up for that person.'] : result.errors });
      throw e;
    }
  });

  // ---------- notifications ----------
  async function notifyPicks(sender, eater, week, s, updated) {
    if (!push.enabled) return;
    const [logins, doc] = await Promise.all([listLogins(store), store.getPush()]);
    const to = logins.filter(l => l.meals && l.name !== sender && doc.prefs[l.name]?.picks).map(l => l.name);
    const msg = picksMessage(eater, weekLabel(week), s.weeks[week]?.lunch?.[eater.id] || {}, updated, s.weeks[week]?.skip?.[eater.id] || []);
    await notify(store, push, to, { ...msg, url: 'app' });
  }

  app.get('/api/push', signedIn, async (req, res) => {
    const doc = await store.getPush();
    res.set('Cache-Control', 'no-store');
    res.json({ enabled: push.enabled, publicKey: push.publicKey, devices: (doc.devices[req.user.name] || []).length, prefs: doc.prefs[req.user.name] || {}, canHearPicks: !!req.user.meals });
  });
  app.post('/api/push/devices', signedIn, sameOrigin, async (req, res) => {
    if (!push.enabled) return res.status(503).json({ error: 'Notifications aren\'t set up on this planner yet.' });
    const sub = cleanSubscription(req.body?.subscription);
    if (!sub) return res.status(400).json({ error: 'This browser\'s notification details weren\'t accepted.' });
    await addDevice(store, req.user.name, sub, req.body?.label);
    res.json({ ok: true });
  });
  app.delete('/api/push/devices', signedIn, sameOrigin, async (req, res) => {
    await removeDevice(store, req.user.name, String(req.body?.endpoint || ''));
    res.json({ ok: true });
  });
  app.patch('/api/push/prefs', signedIn, sameOrigin, async (req, res) => {
    if (req.body?.picks && !req.user.meals) return res.status(403).json({ error: 'Only people who plan the meals can hear about picks.' });
    await setPrefs(store, req.user.name, { picks: req.body?.picks });
    res.json({ ok: true });
  });
  app.post('/api/push/test', signedIn, sameOrigin, async (req, res) => {
    const n = await notify(store, push, [req.user.name], { title: 'Notifications are on', body: 'This is how the meal planner will let you know.', tag: 'test', url: 'app' });
    res.json({ reached: n });
  });
  // For planners: which logins have at least one device signed up (used next to reminder settings).
  app.get('/api/push/summary', signedIn, parentOnly, async (req, res) => {
    const doc = await store.getPush();
    res.json({ enabled: push.enabled, devices: Object.fromEntries(Object.entries(doc.devices).map(([k, v]) => [k, v.length])) });
  });

  // ---------- logins (grown-ups only) ----------
  const loginRoute = fn => async (req, res, next) => {
    try { await fn(req, res); } catch (e) { if (e instanceof LoginError) return res.status(e.status).json({ error: e.message }); next(e); }
  };
  app.get('/api/logins', signedIn, parentOnly, loginRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ logins: await listLogins(store), you: req.user.name, minPassword: MIN_PASSWORD });
  }));
  app.post('/api/logins', signedIn, parentOnly, sameOrigin, loginRoute(async (req, res) => {
    await addLogin(store, req.body || {});
    res.json({ logins: await listLogins(store) });
  }));
  app.patch('/api/logins/:name', signedIn, parentOnly, sameOrigin, loginRoute(async (req, res) => {
    const { password, role, meals, signOut } = req.body || {};
    const name = req.params.name.toLowerCase();
    if (name === req.user.name && role !== undefined && role !== 'parent') throw new LoginError('You can\'t take away your own planning access.');
    const token = await updateLogin(store, name, { password, role, meals: meals === undefined ? undefined : !!meals, signOut: !!signOut });
    // Changing your own password keeps you signed in here while ending your other sessions.
    if (name === req.user.name) req.session = { uid: name, t: token };
    res.json({ logins: await listLogins(store) });
  }));
  app.delete('/api/logins/:name', signedIn, parentOnly, sameOrigin, loginRoute(async (req, res) => {
    const name = req.params.name.toLowerCase();
    if (name === req.user.name) throw new LoginError('You can\'t remove your own login while you\'re using it.');
    const { stillWorks } = await removeLogin(store, name);
    res.json({ logins: await listLogins(store), stillWorks });
  }));

  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong.' }); });
  return app;
}
