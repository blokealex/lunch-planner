import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieSession from 'cookie-session';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import { validatePicks, isWeekKey, mondayOf, dateKey, DAYS, GROUPS, NEED } from '../public/rules.js';
import { migrate } from './defaults.js';

// The app can run on its own (server.js) or be mounted inside another Express site:
//   site.use('/lunch', createApp({...}))  — every link and fetch in the pages is relative.
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Roles: 'parent' plans everything; 'child' and 'eater' (a grown-up who only picks their own
// lunches) see just their own picker, matched to a lunch eater by login name.
export const ROLES = ['parent', 'child', 'eater'];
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
  }
  if (!s.weeks || typeof s.weeks !== 'object' || !Object.keys(s.weeks).every(isWeekKey)) return 'Weeks are malformed.';
  if (!Array.isArray(s.favourites)) return 'Favourites must be a list.';
  return '';
}

/** What a picker needs, and nothing else: their own settings and their own next week. */
function pickerView(s, eater, weeks) {
  return {
    eaters: [eater],
    picked: Object.fromEntries(weeks.map(w => [w, { [eater.id]: s.picked?.[w]?.[eater.id] || null }])),
    weeks: Object.fromEntries(weeks.map(w => [w, { lunch: { [eater.id]: s.weeks?.[w]?.lunch?.[eater.id] || {} } }]))
  };
}

// Compared against when the name is unknown, so a wrong name takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export function createApp({ store, secret, secureCookies = false, now = () => new Date() }) {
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
  const signedIn = (req, res, next) => (req.session?.uid ? next() : req.path.startsWith('/api/') ? res.status(401).json({ error: 'Please log in.' }) : res.redirect(req.baseUrl + '/login'));
  const parentOnly = (req, res, next) => (req.session.role === 'parent' ? next() : res.status(403).json({ error: 'Grown-ups only.' }));
  // Pickers can plan this week (for the days still to come) or next week.
  const thisWeek = () => dateKey(mondayOf(now()));
  const nextWeek = () => { const m = mondayOf(now()); m.setDate(m.getDate() + 7); return dateKey(m); };

  // Every read goes through migrate(), so plans saved by older versions keep working.
  async function firstChildLogin() { return (await store.getUsers()).find(u => u.role === 'child')?.name || ''; }
  async function loadPlan() {
    const plan = await store.getPlan();
    return { ...plan, state: migrate(plan.state, await firstChildLogin()) };
  }
  const update = async fn => { const login = await firstChildLogin(); return store.updatePlan(cur => fn({ ...cur, state: migrate(cur.state, login) })); };

  app.use('/assets', express.static(path.join(root, 'public'), { index: false, maxAge: '1h' }));

  // Simple login throttle: 10 tries per name+address per 15 minutes.
  const tries = new Map();
  const throttled = key => {
    const t = Date.now(), list = (tries.get(key) || []).filter(x => t - x < 15 * 60 * 1000);
    tries.set(key, list);
    return list.length >= 10;
  };

  app.get('/', (req, res) => res.redirect(req.baseUrl + (req.session?.uid ? '/app' : '/login')));
  app.get('/login', (req, res) => res.sendFile(path.join(root, 'views', 'login.html')));
  app.post('/login', sameOrigin, async (req, res) => {
    const name = String(req.body?.name || '').trim().toLowerCase(), password = String(req.body?.password || '');
    const key = `${req.ip}|${name}`;
    if (throttled(key)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
    const user = (await store.getUsers()).find(u => u.name === name && ROLES.includes(u.role));
    const ok = user ? await bcrypt.compare(password, user.hash) : await bcrypt.compare(password, DUMMY_HASH);
    if (!ok) { tries.get(key).push(Date.now()); return res.status(401).json({ error: 'That name and password don\'t match.' }); }
    tries.delete(key);
    req.session = { uid: user.name, role: user.role };
    res.json({ role: user.role, go: isPicker(user.role) ? 'app#pick' : 'app' });
  });
  app.post('/logout', sameOrigin, (req, res) => { req.session = null; res.json({ ok: true }); });

  app.get('/app', signedIn, (req, res) => res.sendFile(path.join(root, 'views', 'app.html')));
  app.get('/api/me', signedIn, (req, res) => res.json({ name: req.session.uid, role: req.session.role, thisWeek: thisWeek(), nextWeek: nextWeek() }));

  app.get('/api/state', signedIn, async (req, res) => {
    const plan = await loadPlan();
    res.set('Cache-Control', 'no-store');
    if (req.session.role === 'parent') return res.json(plan);
    const eater = eaterFor(plan.state, req.session.uid);
    if (!eater) return res.status(404).json({ error: 'No lunches are set up for your login yet. Ask whoever plans the meals to add you on the Lunchboxes tab, with your login name.' });
    res.json({ version: plan.version, state: pickerView(plan.state, eater, [thisWeek(), nextWeek()]) });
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

  // A picker's "Send": the server re-checks every rule before anything is saved.
  // Pickers can only send their own lunches for this week or next week; a parent may send for anyone (eater in the body).
  app.post('/api/picks', signedIn, sameOrigin, async (req, res) => {
    const { week, picks } = req.body || {};
    if (!isWeekKey(week)) return res.status(400).json({ errors: ['That week is not valid.'] });
    if (isPicker(req.session.role) && ![thisWeek(), nextWeek()].includes(week)) return res.status(400).json({ errors: ['You can only plan this week or next week.'] });
    let result, missing = false;
    try {
      const plan = await update(cur => {
        const s = cur.state;
        const eater = isPicker(req.session.role)
          ? eaterFor(s, req.session.uid)
          : s.eaters.find(e => e.id === req.body?.eater);
        if (!eater) { missing = true; throw new Error('invalid'); }
        result = validatePicks(eater, picks);
        if (!result.ok) throw new Error('invalid');
        const w = (s.weeks[week] ||= {});
        w.lunch = { ...(w.lunch || {}), [eater.id]: { ...(w.lunch?.[eater.id] || {}), ...result.clean } };
        s.picked = { ...(s.picked || {}), [week]: { ...(s.picked?.[week] || {}), [eater.id]: new Date().toISOString() } };
        return s;
      });
      res.json({ ok: true, version: plan.version });
    } catch (e) {
      if (e.message === 'invalid') return res.status(missing ? 404 : 422).json({ errors: missing ? ['No lunches are set up for that person.'] : result.errors });
      throw e;
    }
  });

  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong.' }); });
  return app;
}
