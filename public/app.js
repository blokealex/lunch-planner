import { DAYS, SCHOOL_DAYS, NEED, GROUPS, NUT, isTreat, menuFor, blockedReason, requiredOf, dateKey, fromKey, mondayOf, shiftKey } from './rules.js';
import { newEater, SUGGESTIONS, ADULT_SUGGESTIONS } from './defaults.js';
import { buildShopping, lunchLines, ingredientsFor, SECTIONS, DEFAULT_STAPLES, DEFAULT_ITEM_INGREDIENTS } from './shopping.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DN = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const BOX = [['starch', 'Starchy food', 'bread, wrap, pasta…'], ['protein', 'Protein', 'ham, egg, hummus…'], ['veg', 'Veg or salad', 'carrot sticks…'], ['fruit', 'Fruit', 'apple, grapes…'], ['dairy', 'Dairy', 'yoghurt, cheese…'], ['extra', 'Extra', 'popcorn, rice cakes…']];
const ME = [['main', 'Main', 'sandwich, salad, leftovers…'], ['veg', 'Veg or salad', ''], ['fruit', 'Fruit', ''], ['extra', 'Snack (optional)', '']];
const PK_CHILD = { starch: 'Bread, pasta or rice', protein: 'Protein (keeps you full)', veg: 'A veg', fruit: 'A fruit', dairy: 'Something dairy (strong bones)', extra: 'Anything extra?' };
const PK_ADULT = { starch: 'Bread, pasta or grains', protein: 'Protein', veg: 'Veg or salad', fruit: 'Fruit', dairy: 'Dairy', extra: 'Anything extra?' };
const MAIN_SUG = ['Leftovers', 'Soup', 'Jacket potato', 'Salad bowl', 'Sandwich', 'Wrap', 'Pasta salad', 'Omelette'];
const COMBOS = [
  { starch: 'Wholemeal wrap', protein: 'Chicken', veg: 'Pepper strips', fruit: 'Grapes', dairy: 'Cheese cubes' },
  { starch: 'Pasta salad', protein: 'Tuna & sweetcorn', veg: 'Cherry tomatoes', fruit: 'Satsuma', dairy: 'Yoghurt pot' },
  { starch: 'Pitta pocket', protein: 'Hummus', veg: 'Carrot & cucumber sticks', fruit: 'Strawberries', dairy: 'Mini Babybel' },
  { starch: 'Mini bagel', protein: 'Egg mayo', veg: 'Cucumber sticks', fruit: 'Pear', dairy: 'Yoghurt pot', extra: 'Breadsticks' },
  { starch: 'Couscous salad', protein: 'Falafel', veg: 'Cherry tomatoes', fruit: 'Melon chunks', dairy: 'Cheese string' },
  { starch: 'Rice salad', protein: 'Salmon', veg: 'Sweetcorn', fruit: 'Pineapple chunks', dairy: 'Cheese cubes' },
  { starch: 'Grain bowl (rice or quinoa)', protein: 'Halloumi', veg: 'Roasted vegetables', fruit: 'Berries', dairy: 'Greek yoghurt' },
  { starch: 'Sourdough sandwich', protein: 'Smoked salmon', veg: 'Rocket', fruit: 'Apple', dairy: 'Cottage cheese' }
];

// ---------- server ----------
async function api(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(opts.headers || {}) }, credentials: 'same-origin' });
  if (res.status === 401) { location.href = 'login'; throw new Error('signed out'); }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, body };
}

let me = null, state = null, version = 0, saveTimer = null, saving = false, dirty = false;
let wk = dateKey(mondayOf(new Date()));
let sel = null; // the lunch eater shown on the Lunchboxes tab and in the parent's view of the picker
const isParent = () => me?.role === 'parent';
const isPicker = () => !isParent();
const canMeals = () => isParent() || !!me?.meals; // may edit dinners, the shopping list and favourites
const hasPicker = () => !isParent() && !!state?.eaters?.length;
/** The tabs this login can open, first one is where they land. */
const allowedTabs = () => isParent() ? ['lunchbox', 'dinners', 'my-lunches', 'shopping', 'ideas', 'logins', 'pick']
  : canMeals() ? ['dinners', 'shopping', 'ideas', ...(hasPicker() ? ['pick'] : [])] : ['pick'];
const kidMode = () => !canMeals() && tab === 'pick';
const E = () => state.eaters.find(e => e.id === sel) || state.eaters[0];
const nameOf = e => e?.name || (e?.kind === 'adult' ? 'This person' : 'Your child');

const week = (k = wk) => { const w = state.weeks[k] ||= {}; w.dinners ||= {}; w.lunch ||= {}; w.me ||= {}; w.got ||= []; w.more ||= []; return w; };
const lunchOf = (e, k = wk) => (week(k).lunch[e.id] ||= {});
const dateOf = (day, k = wk) => { const d = fromKey(k); d.setDate(d.getDate() + DAYS.indexOf(day)); return d; };
const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dislikeWords = e => (e.dislikes || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const txt = b => Object.values(b || {}).filter(v => typeof v === 'string').join(' ');
const label = g => ({ starch: 'starchy food', protein: 'protein', veg: 'veg', fruit: 'fruit', dairy: 'dairy', main: 'a main' }[g] || g);
const listWords = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

function setMsg(t) { $('#savemsg').textContent = t; }
function markDirty() {
  if (!canMeals()) return;
  dirty = true; setMsg('Saving…');
  clearTimeout(saveTimer); saveTimer = setTimeout(save, 800);
}
async function save() {
  if (saving) { saveTimer = setTimeout(save, 400); return; }
  if (!dirty) return;
  saving = true; dirty = false;
  // Planners save the whole plan; someone who only plans meals saves just dinners, the shopping list and favourites.
  const r = isParent()
    ? await api('api/state', { method: 'PUT', body: JSON.stringify({ version, state }) }).catch(() => null)
    : await api('api/meals', { method: 'PATCH', body: JSON.stringify({ version, favourites: state.favourites, sections: state.sections || {}, ...(state.staples ? { staples: state.staples } : {}), weeks: Object.fromEntries(Object.entries(state.weeks).map(([k, w]) => [k, { dinners: w.dinners || {}, got: w.got || [], more: w.more || [] }])) }) }).catch(() => null);
  saving = false;
  if (!r) { dirty = true; setMsg('Offline: not saved yet'); saveTimer = setTimeout(save, 5000); return; }
  if (r.ok) { version = r.body.version; setMsg(dirty ? 'Saving…' : 'All changes saved'); return; }
  if (r.status === 409) {
    if (r.body.state) { state = r.body.state; version = r.body.version; }
    else { const f = await api('api/state').catch(() => null); if (f?.ok) { state = f.body.state; version = f.body.version; tidyState(); } }
    setMsg('Someone else saved; showing their version'); render(); return;
  }
  setMsg(r.body.error || 'Could not save');
}

// ---------- checks ----------
function checkBox(b, e) {
  b = b || {};
  const filled = g => (b[g] || '').trim();
  const any = BOX.some(([g]) => filled(g));
  const missing = requiredOf(e).filter(g => !filled(g));
  const notes = [], all = txt(b), low = all.toLowerCase();
  if (e.nutFree && NUT.test(all)) notes.push(['warn', 'Looks like it contains nuts, and nut-free is on.']);
  const treat = isTreat(b.extra);
  if (treat) notes.push(['info', 'Counted as a treat this week.']);
  for (const w of dislikeWords(e)) if (low.includes(w)) notes.push(['warn', `${nameOf(e)} isn't keen on ${w}.`]);
  return { any, missing, notes, treat };
}
function checkMe(b) {
  b = b || {};
  const f = g => (b[g] || '').trim();
  const missing = [];
  if (!f('main')) missing.push('main');
  if (!f('veg') && !f('fruit')) missing.push('veg or fruit');
  return { any: ME.some(([g]) => f(g)), missing, notes: [], treat: false };
}

// ---------- lunch cards ----------
// scope is 'lunch' (a lunch eater's box) or 'me' (the planner's own lunches).
function card(scope, day, fields, b, e) {
  b = b || {};
  const req = e ? requiredOf(e) : [];
  return `<article class="box" id="c-${scope}-${day}"><header><h3>${DN[day]} <small style="font:600 14px 'Nunito Sans',sans-serif;color:var(--soft)">${short(dateOf(day))}</small></h3><span class="st" id="s-${scope}-${day}"></span></header>
  <div class="bento ${scope === 'me' ? 'me' : 'kid'}">${fields.map(([f, l, ph]) => `<label class="cmp${(b[f] || '').trim() ? ' on' : ''}" data-g="${f}" style="--g:var(--${f})"><span>${l}${e && !req.includes(f) ? ' (optional)' : ''}</span><b class="val${(b[f] || '').trim() ? '' : ' ph'}" aria-hidden="true">${esc((b[f] || '').trim() || ph)}</b><input data-s="${scope}" data-d="${day}" data-f="${f}" list="dl-${f}" value="${esc(b[f])}" placeholder="${esc(ph)}" autocomplete="off"></label>`).join('')}</div>
  <ul class="notes" id="n-${scope}-${day}"></ul>
  <div class="acts">${scope === 'lunch' ? `<button data-act="suggest" data-d="${day}">Suggest a lunchbox</button>` : `<button data-act="left" data-d="${day}">Use last night's leftovers</button>`}<button class="ghost" data-act="clear" data-s="${scope}" data-d="${day}">Clear</button>${scope === 'lunch' ? `<button class="ghost" data-act="skip" data-d="${day}">No packed lunch</button>` : ''}</div></article>`;
}
/** A lunch day marked as not needed this week (a trip, school dinners, a day off). */
function skippedCard(day) {
  return `<article class="box skipped" id="c-lunch-${day}"><header><h3>${DN[day]} <small style="font:600 14px 'Nunito Sans',sans-serif;color:var(--soft)">${short(dateOf(day))}</small></h3><span class="st">No packed lunch</span></header>
  <p class="empty" style="padding:8px 0 4px">No packed lunch needed this day. It's left out of their picker, the shopping list and reminders.</p>
  <div class="acts"><button class="ghost" data-act="unskip" data-d="${day}">Needs a packed lunch after all</button></div></article>`;
}
function refresh(scope, day) {
  const e = E();
  const b = scope === 'lunch' ? lunchOf(e)[day] || {} : week().me[day] || {};
  const r = scope === 'lunch' ? checkBox(b, e) : checkMe(b);
  const c = $(`#c-${scope}-${day}`); if (!c) return;
  c.querySelectorAll('.cmp').forEach(l => {
    const v = (b[l.dataset.g] || '').trim(), val = l.querySelector('.val');
    l.classList.toggle('on', !!v);
    val.textContent = v || l.querySelector('input').placeholder;
    val.classList.toggle('ph', !v);
  });
  const st = $(`#s-${scope}-${day}`);
  st.className = 'st ' + (!r.any ? '' : r.missing.length ? 'warn' : 'ok');
  st.textContent = !r.any ? 'Empty' : r.missing.length ? 'Missing ' + r.missing.map(label).join(', ') : 'Balanced ✓';
  $(`#n-${scope}-${day}`).innerHTML = r.notes.map(([t, m]) => `<li class="${t}">${esc(m)}</li>`).join('');
}
function variety(boxes, days) {
  const set = new Set();
  for (const d of days) { const b = boxes[d] || {}; for (const g of ['veg', 'fruit']) (b[g] || '').split(/,|&|\band\b|\//).map(s => s.trim().toLowerCase()).filter(Boolean).forEach(s => set.add(s)); }
  return set.size;
}
function lunchSummary() {
  const e = E(), boxes = lunchOf(e), days = DAYS.filter(d => e.days.includes(d) && !skipOf(e).includes(d));
  const rs = days.map(d => checkBox(boxes[d], e));
  const bal = rs.filter(r => r.any && !r.missing.length).length;
  const treats = rs.filter(r => r.treat).length;
  const flags = rs.reduce((n, r) => n + r.notes.filter(x => x[0] === 'warn').length, 0);
  const pk = state.picked?.[wk]?.[e.id] ? `<div><b>Chosen</b><small>by ${esc(nameOf(e))} on the picker</small></div>` : '';
  $('#kidsum').innerHTML = pk + `<div><b>${bal} of ${days.length}</b><small>lunchboxes balanced</small></div><div><b>${variety(boxes, days)}</b><small>different fruit &amp; veg</small></div><div><b>${treats}</b><small>${treats === 1 ? 'treat' : 'treats'} this week</small></div><div><b>${flags || 'Clear'}</b><small>${flags ? 'things to check' : 'nothing to check'}</small></div>`;
}
function meSummary() {
  const bal = SCHOOL_DAYS.filter(d => { const r = checkMe(week().me[d]); return r.any && !r.missing.length; }).length;
  const planned = SCHOOL_DAYS.filter(d => checkMe(week().me[d]).any).length;
  $('#mesum').innerHTML = `<div><b>${planned} of 5</b><small>workday lunches planned</small></div><div><b>${bal}</b><small>with a main plus fruit or veg</small></div><div><b>${variety(week().me, SCHOOL_DAYS)}</b><small>different fruit &amp; veg</small></div>`;
}

// ---------- tabs ----------
function renderDatalists() {
  const lists = { ...(E()?.menu || {}), main: MAIN_SUG };
  $('#dls').innerHTML = Object.entries(lists).map(([g, l]) => `<datalist id="dl-${g}">${l.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`).join('') + `<datalist id="dl-fav">${state.favourites.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist>`;
}
function renderLunch() {
  $('#people').innerHTML = state.eaters.map(e => `<button data-act="person" data-id="${esc(e.id)}" aria-pressed="${e.id === E().id}">${esc(e.name || 'New person')}</button>`).join('');
  const e = E();
  if (!e) { $('#kidcards').innerHTML = '<p class="empty">Add someone to plan their lunches.</p>'; return; }
  const who = nameOf(e), req = requiredOf(e);
  $('#pname').value = e.name || '';
  $('#plogin').value = e.login || '';
  $('#pkind').innerHTML = [['child', 'Child'], ['adult', 'Grown-up']].map(([k, l]) => `<button data-act="kind" data-k="${k}" aria-pressed="${e.kind === k}">${l}</button>`).join('');
  $('#nutfree').checked = !!e.nutFree;
  $('#dislikes').value = e.dislikes || '';
  $('#treats').value = String(e.treats); $('#maxrep').value = String(e.maxRep);
  $('#pksum').textContent = `${e.name ? e.name + "'s" : 'Their'} picker: what they can choose and the rules`;
  $('#openpick').textContent = `Open ${e.name ? e.name + "'s" : 'their'} picker`;
  $('#preq').innerHTML = NEED.map(g => `<button data-act="req" data-g="${g}" aria-pressed="${req.includes(g)}">${label(g).replace(/^./, c => c.toUpperCase())}</button>`).join('');
  const loginNote = e.login ? `They log in as "${e.login}".` : e.name ? `With no login name here, the login "${e.name.trim().toLowerCase()}" opens this picker.` : 'Add their name or login name so their picker can find them.';
  const rm = { on: true, day: 'sun', time: '17:00', nudge: false, ...(e.remind || {}) };
  const hours = Array.from({ length: 16 }, (_, i) => `${String(i + 6).padStart(2, '0')}:00`);
  $('#premind').innerHTML = `<label class="tog"><input type="checkbox" data-rem="on" ${rm.on ? 'checked' : ''}> Remind them to pick next week's lunches</label>
    <label class="field">On<select data-rem="day">${DAYS.map(d => `<option value="${d}" ${d === rm.day ? 'selected' : ''}>${DN[d]}</option>`).join('')}</select></label>
    <label class="field">At<select data-rem="time">${hours.map(h => `<option ${h === rm.time ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
    <label class="tog"><input type="checkbox" data-rem="nudge" ${rm.nudge ? 'checked' : ''}> Also nudge on Monday at 7am if this week isn't picked</label>
    <p class="samp" id="premdev" style="flex-basis:100%;margin:0"></p>`;
  const login = (e.login || e.name || '').trim().toLowerCase();
  api('api/push/summary').then(r => {
    const el = $('#premdev'); if (!el || !r.ok) return;
    const n = r.body.devices[login] || 0;
    el.textContent = !r.body.enabled ? "Notifications aren't set up on this planner yet, so no reminders will go out."
      : !login ? 'Add their name or login name so reminders can reach them.'
      : n ? `${who} has notifications on for ${n} device${n === 1 ? '' : 's'}.`
      : `${who} hasn't turned notifications on yet. They do that from the Notifications button at the top (on an iPhone or iPad, open the planner from the Home Screen first).`;
  }).catch(() => {});
  $('#pkhelp').textContent = `${who} has to pick ${listWords(req.map(label))} for every lunch before moving on; the rest are optional. They only see the foods listed below${e.nutFree ? ', with anything containing nuts hidden' : ''}. ${loginNote} The server checks the same rules when they send their week.`;
  $('#menus').innerHTML = GROUPS.map(g => `<label style="--g:var(--${g})">${g === 'extra' ? 'Extras (treats count)' : BOX.find(k => k[0] === g)[1]}<textarea data-menu="${g}" aria-label="Choices for ${g}">${esc((e.menu[g] || []).join('\n'))}</textarea></label>`).join('')
    + `<div style="display:grid;align-content:end"><button class="ghost" data-act="resetmenu">Reset to the ${e.kind === 'adult' ? 'grown-up' : 'child'} starter menu</button></div>`;
  const foods = [...new Set(GROUPS.flatMap(g => e.menu[g] || []))];
  $('#itemingr').innerHTML = foods.map(f => `<label class="ii"><span>${esc(f)}</span><input data-ii="${esc(f.trim().toLowerCase())}" data-name="${esc(f.trim())}" value="${esc(ingredientsFor(state, f).join(', '))}" autocomplete="off" aria-label="What to buy for ${esc(f)}"></label>`).join('');
  $('#pdays').innerHTML = SCHOOL_DAYS.map(d => `<button data-act="day" data-d="${d}" aria-pressed="${e.days.includes(d)}">${DN[d].slice(0, 3)}</button>`).join('');
  const days = DAYS.filter(d => e.days.includes(d)), boxes = lunchOf(e);
  const skip = skipOf(e);
  $('#kidcards').innerHTML = days.length ? days.map(d => skip.includes(d) ? skippedCard(d) : card('lunch', d, BOX, boxes[d], e)).join('') : `<p class="empty">Pick which days ${esc(who)} takes a packed lunch.</p>`;
  days.filter(d => !skip.includes(d)).forEach(d => refresh('lunch', d)); lunchSummary();
}
function renderMe() {
  $('#mecards').innerHTML = SCHOOL_DAYS.map(d => card('me', d, ME, week().me[d])).join('');
  SCHOOL_DAYS.forEach(d => refresh('me', d)); meSummary();
}
function renderDinners() {
  $('#dinlist').innerHTML = DAYS.map(d => {
    const b = week().dinners[d] || {}, n = (b.ingr || '').split('\n').filter(s => s.trim()).length;
    return `<li><h3>${DN[d]}<small>${short(dateOf(d))}</small></h3><div class="dmain"><div class="drow"><input type="text" data-s="dinners" data-d="${d}" data-f="meal" list="dl-fav" value="${esc(b.meal)}" placeholder="What's for dinner?" autocomplete="off"><label class="tog"><input type="checkbox" data-s="dinners" data-d="${d}" data-f="extra" ${b.extra ? 'checked' : ''}> Cook extra for lunch</label><button class="ghost" data-act="fav" data-d="${d}">Save as favourite</button></div>
    <details${n ? '' : ' open'}><summary>Ingredients (${n}) for the shopping list</summary><textarea data-s="dinners" data-d="${d}" data-f="ingr" placeholder="One per line">${esc(b.ingr)}</textarea></details></div></li>`;
  }).join('');
}
/** The week's shopping list, grouped by shop section with amounts added up (see shopping.js). */
function shopItems() {
  const w = week(), lines = [];
  DAYS.forEach(d => (w.dinners[d]?.ingr || '').split('\n').forEach(text => text.trim() && lines.push({ text, from: 'dinner' })));
  (isParent() ? lunchLines(state, wk) : (w.lunchItems || [])).forEach(text => lines.push({ text, from: 'lunch' }));
  w.more.forEach(text => lines.push({ text, from: 'extra' }));
  return buildShopping(lines, { sections: state.sections || {}, staples: state.staples ?? DEFAULT_STAPLES });
}
function renderShop() {
  const w = week(), groups = shopItems();
  const sectionPick = it => `<select class="sect" data-act="sect" data-k="${esc(it.key)}" aria-label="Shop section for ${esc(it.name)}">${SECTIONS.map(([id, t]) => `<option value="${id}" ${id === it.section ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const html = groups.map(g => `<section><h3>${g.title}</h3>${g.id === 'staples' ? '<p class="samp" style="margin:0 0 6px">Usually in the cupboard. Check before you go.</p>' : ''}${g.items.map(it => {
    const got = w.got.includes(it.key);
    return `<div class="srow${got ? ' got' : ''}"><label><input type="checkbox" data-act="got" data-v="${esc(it.key)}" ${got ? 'checked' : ''}><span>${esc(it.name)}${it.amount ? ` <small>${esc(it.amount)}</small>` : ''}</span></label>${g.id === 'staples' ? '' : sectionPick(it)}</div>`;
  }).join('')}</section>`).join('');
  $('#shoplist').innerHTML = html || '<p class="empty">Nothing yet. Plan some dinners and lunches and their ingredients land here.</p>';
  if (document.activeElement !== $('#staples')) $('#staples').value = (state.staples ?? DEFAULT_STAPLES).join('\n');
}
function renderIdeas() {
  $('#favs').innerHTML = state.favourites.map((f, i) => `<div class="fav"><input data-s="fav" data-d="${i}" data-f="name" value="${esc(f.name)}" placeholder="Dinner name"><textarea data-s="fav" data-d="${i}" data-f="ingr" rows="4" placeholder="Ingredients, one per line">${esc(f.ingr)}</textarea><button class="ghost" data-act="delfav" data-d="${i}">Remove</button></div>`).join('') || '<p class="empty">No favourites yet.</p>';
  $('#combos').innerHTML = COMBOS.map(c => `<div class="combo"><b>${esc(c.starch)} with ${esc(c.protein.toLowerCase())}</b><br>${esc([c.veg, c.fruit, c.dairy, c.extra].filter(Boolean).join(' · '))}</div>`).join('');
}

/** A random lunch from this person's own menu that keeps to their rules. */
function suggest(e, day) {
  const boxes = lunchOf(e), bad = dislikeWords(e), box = {};
  for (const g of requiredOf(e)) {
    const ok = menuFor(e, g).filter(o => !bad.some(x => o.toLowerCase().includes(x)) && !blockedReason(e, boxes, day, g, o));
    if (ok.length) box[g] = ok[Math.floor(Math.random() * ok.length)];
  }
  return box;
}

// ---------- logins ----------
const ROLE_LABEL = { parent: 'Run the planner (everything)', eater: 'Pick own lunches (grown-up)', child: 'Pick own lunches (child)' };
let loginData = null;
function loginMsg(text, ok = true) { const m = $('#lmsg'); m.textContent = text; m.className = 'lmsg ' + (ok ? 'ok' : 'bad'); }
async function renderLogins() {
  $('#nl-help').textContent = `Passwords need at least ${me.minPassword || 10} characters. After adding someone who picks their own lunches, add them on the Lunchboxes tab too.`;
  const r = await api('api/logins').catch(() => null);
  if (!r?.ok) { loginMsg(r?.body?.error || 'Could not load the logins.', false); return; }
  loginData = r.body;
  drawLogins();
}
function drawLogins() {
  const you = loginData.you;
  $('#loginrows').innerHTML = loginData.logins.map(l => {
    const self = l.name === you, n = esc(l.name);
    const where = l.inApp && l.inSetting ? 'Set here, and in the Netlify setting' : l.inApp ? 'Set here' : 'Netlify setting';
    return `<tr><td>${n}${self ? ' <small style="font:600 14px \'Nunito Sans\',sans-serif;color:var(--soft)">(you)</small>' : ''}</td>
      <td><select data-act="lrole" data-n="${n}" aria-label="What ${n} can do" ${self ? 'disabled' : ''}>${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${k === l.role ? 'selected' : ''}>${v}</option>`).join('')}</select>
        ${l.role === 'parent' ? '' : `<label class="tog" style="min-height:36px;margin-top:6px;font-size:15px"><input type="checkbox" data-act="lmeals" data-n="${n}" ${l.meals ? 'checked' : ''}> Can plan family meals</label>`}</td>
      <td><div class="lacts"><input type="password" id="pw-${n}" placeholder="New password" autocomplete="new-password" aria-label="New password for ${n}"><button class="ghost" data-act="lpw" data-n="${n}">Set</button></div><div class="where">${where}</div></td>
      <td><div class="lacts"><button class="ghost" data-act="lout" data-n="${n}">Log out everywhere</button>${self ? '' : `<button class="ghost" data-act="ldel" data-n="${n}">Remove</button>`}</div></td></tr>`;
  }).join('');
}
async function loginCall(url, method, body, done) {
  const r = await api(url, { method, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  if (!r) { loginMsg('No connection. Try again.', false); return; }
  if (!r.ok) { loginMsg(r.body.error || 'That didn\'t work.', false); drawLogins(); return; }
  loginData.logins = r.body.logins; drawLogins(); loginMsg(done(r.body));
}
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset?.act === 'sect' && canMeals()) { (state.sections ||= {})[t.dataset.k] = t.value; markDirty(); renderShop(); return; }
  if (t.dataset?.act === 'lmeals') { loginCall(`api/logins/${encodeURIComponent(t.dataset.n)}`, 'PATCH', { meals: t.checked }, () => t.checked ? `${t.dataset.n} can now plan family meals: dinners, the shopping list and favourites.` : `${t.dataset.n} can no longer plan family meals.`); return; }
  if (t.dataset?.act !== 'lrole') return;
  loginCall(`api/logins/${encodeURIComponent(t.dataset.n)}`, 'PATCH', { role: t.value }, () => `${t.dataset.n} can now: ${ROLE_LABEL[t.value].toLowerCase()}.`);
});
$('#addlogin').addEventListener('submit', ev => {
  ev.preventDefault();
  const name = $('#nl-name').value.trim().toLowerCase(), role = $('#nl-role').value, password = $('#nl-pw').value;
  loginCall('api/logins', 'POST', { name, role, password }, () => { $('#nl-name').value = ''; $('#nl-pw').value = ''; return `Added ${name}.${role !== 'parent' ? ' Now add them on the Lunchboxes tab so their picker finds their lunches.' : ''}`; });
});

// ---------- picker ----------
// Days are saved one at a time. A day counts as saved when it matches what the server last
// accepted; the week is done when every remaining (not skipped) lunch day is saved.
let pkWk = null, pkDay = null;
const pkWeek = () => pkWk || (pkWk = defaultPkWeek(E()));
const skipOf = (e, k = wk) => week(k).skip?.[e.id] || [];
const daysOf = (e, k = wk) => e.days.filter(d => !skipOf(e, k).includes(d));
/** This week while any of their lunch days are still to come and they haven't finished it; otherwise next week. */
function defaultPkWeek(e) {
  const today = (new Date().getDay() + 6) % 7, last = Math.max(-1, ...daysOf(e, me.thisWeek).map(d => DAYS.indexOf(d)));
  return today <= last && !state.picked?.[me.thisWeek]?.[e.id] ? me.thisWeek : me.nextWeek;
}
const pkDone = (b, e) => requiredOf(e).every(g => (b?.[g] || '').trim());
const boxKey = b => JSON.stringify(GROUPS.map(g => String(b?.[g] || '').trim()));
let savedBoxes = {}; // { week: { day: box } } as last accepted by the server
function snapshotSaved(e) { for (const k of [me.thisWeek, me.nextWeek]) savedBoxes[k] = structuredClone(state.weeks?.[k]?.lunch?.[e.id] || {}); }
const isSaved = (e, k, d) => pkDone(lunchOf(e, k)[d], e) && boxKey(lunchOf(e, k)[d]) === boxKey(savedBoxes[k]?.[d]);
const draftKey = (e, k = pkWeek()) => `lp-picks-${e.id}-${k}`;
function keepDraft(e) { try { localStorage.setItem(draftKey(e), JSON.stringify(lunchOf(e, pkWeek()))); } catch (x) {} }
function loadDrafts(e) {
  for (const k of [me.thisWeek, me.nextWeek]) {
    try { const d = JSON.parse(localStorage.getItem(draftKey(e, k)) || 'null'); if (d) week(k).lunch[e.id] = { ...(state.weeks?.[k]?.lunch?.[e.id] || {}), ...d }; } catch (x) {}
  }
}
function renderPick() {
  if (!(pkWeek() in savedBoxes)) savedBoxes[pkWeek()] = structuredClone(state.weeks?.[pkWeek()]?.lunch?.[E().id] || {});
  const e = E(), tk = pkWeek(), boxes = lunchOf(e, tk), req = requiredOf(e), skip = skipOf(e, tk), days = daysOf(e, tk);
  const PK = e.kind === 'adult' ? PK_ADULT : PK_CHILD;
  $('#pk-title').textContent = e.name ? `${e.name}, choose your lunches` : 'Choose your lunches';
  $('#pk-weeks').innerHTML = [[me.thisWeek, 'This week'], [me.nextWeek, 'Next week']].map(([k, l]) => `<button data-act="pkweek" data-w="${k}" aria-pressed="${k === tk}">${l} <small>${short(fromKey(k))}</small></button>`).join('');
  $('#pk-sub').textContent = `For the week of ${short(fromKey(tk))}. Pick one from each box marked "pick one", then save each day.`;
  $('#pk-exit').textContent = !canMeals() ? 'Log out' : 'Back to the planner';
  if (!e.days.length) { $('#pk-days').innerHTML = ''; $('#pk-body').innerHTML = '<p class="empty">No lunch days are set up yet. Ask whoever plans the meals to choose them.</p>'; $('#pk-foot').innerHTML = ''; return; }
  $('#pk-days').innerHTML = e.days.map(d => skip.includes(d)
    ? `<button disabled title="No packed lunch needed">${DN[d]} <small>no lunch</small></button>`
    : `<button data-act="pkday" data-d="${d}" aria-pressed="${d === pkDay}">${DN[d]}${isSaved(e, tk, d) ? ' ✓' : pkDone(boxes[d], e) ? ' •' : ''}</button>`).join('');
  if (!days.length) { $('#pk-body').innerHTML = '<div class="done">No packed lunches needed this week!</div>'; $('#pk-foot').innerHTML = ''; return; }
  const allSaved = days.every(d => isSaved(e, tk, d));
  if (!days.includes(pkDay)) pkDay = allSaved ? null : days.find(d => !isSaved(e, tk, d)) || days[0];
  if (allSaved && !pkDay) {
    $('#pk-body').innerHTML = `<div class="done">All done! Your lunches for ${tk === me.thisWeek ? 'this week' : 'next week'} are in the plan.</div><p class="samp">Tap a day above to change it.</p>`;
    $('#pk-foot').innerHTML = ''; return;
  }
  const box = boxes[pkDay] || {};
  $('#pk-body').innerHTML = GROUPS.map(g => {
    const cur = box[g] || '', must = req.includes(g);
    const opts = menuFor(e, g).map(o => ({ o, on: o === cur, why: o === cur ? '' : blockedReason({ ...e, days }, boxes, pkDay, g, o) }));
    const chosen = opts.some(x => x.on);
    const tiles = (!must ? [`<button class="tile" data-act="pick" data-g="${g}" data-v="" aria-pressed="${!chosen}">No thanks</button>`] : [])
      .concat(opts.map(x => `<button class="tile" data-act="pick" data-g="${g}" data-v="${esc(x.o)}" aria-pressed="${x.on}" ${x.why ? 'disabled' : ''}>${esc(x.o)}${x.why ? `<small>${x.why}</small>` : g === 'extra' && isTreat(x.o) ? '<small>Treat</small>' : ''}</button>`));
    return `<div class="pk-row" style="--g:var(--${g})"><h3>${PK[g]}<em>${must ? (chosen ? '✓ done' : 'pick one') : '(optional)'}</em></h3><div class="tiles">${tiles.join('')}</div></div>`;
  }).join('');
  const n = req.filter(g => (box[g] || '').trim()).length;
  const next = days.find(d => d !== pkDay && !isSaved(e, tk, d));
  const saved = isSaved(e, tk, pkDay);
  $('#pk-foot').innerHTML = `<span>${DN[pkDay]}: ${saved ? 'saved ✓' : `${n} of ${req.length} picked`}</span>` +
    (!pkDone(box, e) ? `<span style="color:var(--soft);font-weight:600">Pick ${req.filter(g => !(box[g] || '').trim()).map(label).join(', ')}</span>`
      : !saved ? `<button data-act="pksave">Save ${DN[pkDay]}</button>`
      : next ? `<button data-act="pkday" data-d="${next}">Next: ${DN[next]}</button>`
      : `<button data-act="pkdone">Finished</button>`);
}
async function saveDay() {
  const e = E(), tk = pkWeek(), d = pkDay, box = lunchOf(e, tk)[d] || {};
  $('#pk-foot').innerHTML = '<span>Saving…</span>';
  const r = await api('api/picks', { method: 'POST', body: JSON.stringify({ week: tk, picks: { [d]: box }, eater: e.id }) }).catch(() => null);
  if (!r) { $('#pk-errs').innerHTML = '<li>No connection. Try again in a moment.</li>'; renderPick(); return; }
  if (!r.ok) { $('#pk-errs').innerHTML = (r.body.errors || [r.body.error || 'Could not save']).map(x => `<li>${esc(x)}</li>`).join(''); renderPick(); return; }
  (savedBoxes[tk] ||= {})[d] = structuredClone(box);
  version = r.body.version;
  if (r.body.complete) { ((state.picked ||= {})[tk] ||= {})[e.id] = new Date().toISOString(); try { localStorage.removeItem(draftKey(e)); } catch (x) {} }
  const next = daysOf(e, tk).find(x => !isSaved(e, tk, x));
  pkDay = next || null;
  renderPick(); scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- routing ----------
const TABS = ['lunchbox', 'dinners', 'my-lunches', 'shopping', 'ideas', 'logins', 'pick'];
let tab = 'lunchbox';
function render() {
  const end = fromKey(shiftKey(wk, 6));
  $('#wklabel').textContent = `${short(fromKey(wk))} – ${short(end)}`;
  TABS.forEach(t => { $('#p-' + t).hidden = t !== tab; const a = $(`#tabs a[data-tab="${t}"]`); if (!a) return; a.removeAttribute('aria-current'); if (t === tab) a.setAttribute('aria-current', 'page'); });
  const ok = allowedTabs();
  document.querySelectorAll('#tabs a').forEach(a => { a.hidden = !ok.includes(a.dataset.tab) || (a.dataset.tab === 'pick' && isParent()); });
  document.body.classList.toggle('kidmode', kidMode());
  $('.top h1').textContent = kidMode() ? 'Lunch picker' : 'Family meal planner';
  renderDatalists();
  ({ lunchbox: renderLunch, dinners: renderDinners, 'my-lunches': renderMe, shopping: renderShop, ideas: renderIdeas, logins: renderLogins, pick: renderPick })[tab]();
}
function route() {
  const h = location.hash.slice(1);
  const ok = allowedTabs();
  tab = ok.includes(h) ? h : ok[0];
  render();
}

// ---------- events ----------
// The food boxes show a wrapped label until tapped; put the cursor at the end when the field appears.
document.addEventListener('focusin', ev => {
  const t = ev.target;
  if (t.matches?.('.cmp input')) requestAnimationFrame(() => { const n = t.value.length; try { t.setSelectionRange(n, n); } catch (x) {} });
});
document.addEventListener('input', ev => {
  const t = ev.target, s = t.dataset.s; if (!s || (!isParent() && !(canMeals() && ['dinners', 'fav'].includes(s)))) return;
  const d = t.dataset.d, f = t.dataset.f, v = t.type === 'checkbox' ? t.checked : t.value;
  if (s === 'fav') { state.favourites[+d][f] = v; markDirty(); return; }
  const w = week();
  const target = s === 'lunch' ? lunchOf(E()) : w[s];
  (target[d] ||= {})[f] = v; markDirty();
  if (s === 'lunch') { refresh(s, d); lunchSummary(); }
  if (s === 'me') { refresh(s, d); meSummary(); }
  if (s === 'dinners' && f === 'meal') {
    const fav = state.favourites.find(x => x.name.toLowerCase() === v.trim().toLowerCase());
    if (fav && !(w.dinners[d].ingr || '').trim()) {
      w.dinners[d].ingr = fav.ingr;
      const ta = $(`textarea[data-d="${d}"][data-f="ingr"]`), det = ta.closest('details');
      ta.value = fav.ingr; det.open = false;
      det.querySelector('summary').textContent = `Ingredients (${fav.ingr.split('\n').filter(Boolean).length}) for the shopping list`;
    }
  }
});
const recheck = () => { daysOf(E()).forEach(d => refresh('lunch', d)); lunchSummary(); };
$('#pname').addEventListener('input', ev => { E().name = ev.target.value.trim(); markDirty(); const b = $(`#people [data-id="${CSS.escape(E().id)}"]`); if (b) b.textContent = E().name || 'New person'; });
$('#pname').addEventListener('change', () => renderLunch());
$('#plogin').addEventListener('input', ev => { E().login = ev.target.value.trim().toLowerCase(); markDirty(); });
$('#plogin').addEventListener('change', () => renderLunch());
$('#dislikes').addEventListener('input', ev => { E().dislikes = ev.target.value; markDirty(); recheck(); });
$('#nutfree').addEventListener('change', ev => { E().nutFree = ev.target.checked; markDirty(); recheck(); });
$('#treats').addEventListener('change', ev => { E().treats = +ev.target.value; markDirty(); });
$('#maxrep').addEventListener('change', ev => { E().maxRep = +ev.target.value; markDirty(); });
$('#staples').addEventListener('input', ev => { if (!canMeals()) return; state.staples = ev.target.value.split('\n').map(x => x.trim()).filter(Boolean); markDirty(); });
$('#staples').addEventListener('change', () => renderShop());
$('#itemingr').addEventListener('input', ev => {
  const k = ev.target.dataset.ii; if (!k) return;
  const list = ev.target.value.split(',').map(x => x.trim()).filter(Boolean);
  const dflt = DEFAULT_ITEM_INGREDIENTS[k] || [ev.target.dataset.name];
  state.itemIngredients ||= {};
  if (!list.length || list.join('|').toLowerCase() === dflt.join('|').toLowerCase()) delete state.itemIngredients[k]; else state.itemIngredients[k] = list;
  markDirty();
});
$('#premind').addEventListener('change', ev => {
  const k = ev.target.dataset.rem; if (!k) return;
  const e = E(); e.remind = { on: true, day: 'sun', time: '17:00', nudge: false, ...(e.remind || {}), [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value };
  markDirty();
});
$('#menus').addEventListener('input', ev => { const g = ev.target.dataset.menu; if (!g) return; E().menu[g] = ev.target.value.split('\n').map(s => s.trim()).filter(Boolean); markDirty(); renderDatalists(); });
$('#addperson').onclick = () => { const e = newEater({ kind: 'adult', days: ['mon', 'tue', 'wed', 'thu', 'fri'] }); state.eaters.push(e); sel = e.id; markDirty(); renderLunch(); renderDatalists(); $('#pname').focus(); };
$('#delperson').onclick = () => {
  const e = E();
  if (state.eaters.length < 2) { alert('Keep at least one person. You can rename them instead.'); return; }
  if (!confirm(`Remove ${nameOf(e)} and their lunch plans?`)) return;
  state.eaters = state.eaters.filter(x => x.id !== e.id);
  for (const w of Object.values(state.weeks)) if (w.lunch) delete w.lunch[e.id];
  sel = state.eaters[0].id; markDirty(); renderLunch(); renderDatalists();
};

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, d = b.dataset.d;
  if (a === 'pick') { const e = E(), box = (lunchOf(e, pkWeek())[pkDay] ||= {}), g = b.dataset.g; box[g] = box[g] === b.dataset.v && !requiredOf(e).includes(g) ? '' : b.dataset.v; $('#pk-errs').innerHTML = ''; keepDraft(e); renderPick(); return; }
  if (a === 'pkday') { pkDay = d; renderPick(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (a === 'pkweek') { pkWk = b.dataset.w; pkDay = null; $('#pk-errs').innerHTML = ''; renderPick(); return; }
  if (a === 'pksave') { saveDay(); return; }
  if (a === 'pkdone') { pkDay = null; renderPick(); return; }
  if (a === 'lpw') { const i = $('#pw-' + CSS.escape(b.dataset.n)); const n = b.dataset.n; if (!i.value) { i.focus(); return; } loginCall(`api/logins/${encodeURIComponent(n)}`, 'PATCH', { password: i.value }, () => `New password set for ${n}. They've been logged out everywhere else.`); return; }
  if (a === 'lout') { const n = b.dataset.n; if (!confirm(`Log ${n} out on every device?`)) return; loginCall(`api/logins/${encodeURIComponent(n)}`, 'PATCH', { signOut: true }, () => `${n} has been logged out everywhere${n === loginData.you ? ' else' : ''}.`); return; }
  if (a === 'ldel') { const n = b.dataset.n; if (!confirm(`Remove the login ${n}?`)) return; loginCall(`api/logins/${encodeURIComponent(n)}`, 'DELETE', null, body => body.stillWorks ? `Removed ${n} from here and logged them out. They're also in the Netlify setting, so that password still works until you take them out of LUNCH_USERS.` : `Removed ${n}.`); return; }
  if (!isParent() && !(canMeals() && ['fav', 'delfav', 'got'].includes(a))) return;
  const w = week(), e = E();
  if (a === 'person') { sel = b.dataset.id; pkWk = null; pkDay = null; savedBoxes = {}; renderLunch(); renderDatalists(); }
  else if (a === 'skip' || a === 'unskip') {
    const sk = ((w.skip ||= {})[e.id] ||= []);
    w.skip[e.id] = a === 'skip' ? DAYS.filter(x => x === d || sk.includes(x)) : sk.filter(x => x !== d);
    markDirty(); renderLunch();
  }
  else if (a === 'kind') { e.kind = b.dataset.k; markDirty(); renderLunch(); }
  else if (a === 'req') { const s = new Set(requiredOf(e)); s.has(b.dataset.g) ? s.delete(b.dataset.g) : s.add(b.dataset.g); if (!s.size) return; e.required = NEED.filter(g => s.has(g)); markDirty(); renderLunch(); }
  else if (a === 'resetmenu') { if (!confirm(`Replace ${nameOf(e)}'s menu with the ${e.kind === 'adult' ? 'grown-up' : 'child'} starter list?`)) return; e.menu = structuredClone(e.kind === 'adult' ? ADULT_SUGGESTIONS : SUGGESTIONS); markDirty(); renderLunch(); renderDatalists(); }
  else if (a === 'day') { const s = new Set(e.days); s.has(d) ? s.delete(d) : s.add(d); e.days = DAYS.filter(x => s.has(x)); markDirty(); renderLunch(); }
  else if (a === 'suggest') { lunchOf(e)[d] = suggest(e, d); markDirty(); renderLunch(); }
  else if (a === 'left') {
    const prevDay = d === 'mon' ? 'sun' : DAYS[DAYS.indexOf(d) - 1], pk = d === 'mon' ? shiftKey(wk, -7) : wk;
    const din = week(pk).dinners[prevDay];
    (w.me[d] ||= {}).main = din?.meal ? 'Leftover ' + din.meal.charAt(0).toLowerCase() + din.meal.slice(1) : 'Leftovers';
    markDirty(); renderMe();
  }
  else if (a === 'clear') { if (b.dataset.s === 'lunch') { delete lunchOf(e)[d]; markDirty(); renderLunch(); } else { delete w.me[d]; markDirty(); renderMe(); } }
  else if (a === 'fav') {
    const m = w.dinners[d] || {}; if (!(m.meal || '').trim()) return;
    const ex = state.favourites.find(x => x.name.toLowerCase() === m.meal.trim().toLowerCase());
    if (ex) ex.ingr = m.ingr || ex.ingr; else state.favourites.push({ name: m.meal.trim(), ingr: m.ingr || '' });
    markDirty(); b.textContent = 'Saved ✓'; renderDatalists();
  }
  else if (a === 'delfav') { state.favourites.splice(+d, 1); markDirty(); renderIdeas(); }
  else if (a === 'got') { const v = b.dataset.v, i = w.got.indexOf(v); i < 0 ? w.got.push(v) : w.got.splice(i, 1); b.closest('.srow').classList.toggle('got', i < 0); markDirty(); }
});

$('#prev').onclick = () => { wk = shiftKey(wk, -7); render(); };
$('#next').onclick = () => { wk = shiftKey(wk, 7); render(); };
$('#today').onclick = () => { wk = dateKey(mondayOf(new Date())); render(); };
$('#copylast').onclick = () => { const last = week(shiftKey(wk, -7)).dinners, w = week(); let n = 0; DAYS.forEach(d => { if (!(w.dinners[d]?.meal || '').trim() && last[d]?.meal) { w.dinners[d] = { ...last[d] }; n++; } }); if (n) { markDirty(); renderDinners(); } };
$('#addfav').onclick = () => { state.favourites.push({ name: '', ingr: '' }); markDirty(); renderIdeas(); const all = document.querySelectorAll('#favs .fav input'); all[all.length - 1]?.focus(); };
const addMore = () => { const i = $('#additem'), v = i.value.trim(); if (!v) return; week().more.push(v); i.value = ''; markDirty(); renderShop(); };
$('#addbtn').onclick = addMore;
$('#additem').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addMore(); } });
$('#copyshop').onclick = async () => {
  const w = week();
  const text = shopItems().map(g => [g, g.items.filter(it => !w.got.includes(it.key))]).filter(([, l]) => l.length)
    .map(([g, l]) => g.title + '\n' + l.map(it => `- ${it.name}${it.amount ? ` (${it.amount})` : ''}`).join('\n')).join('\n\n');
  try { await navigator.clipboard.writeText(text); $('#copymsg').textContent = 'Copied'; } catch (x) { $('#copymsg').textContent = 'Copy was blocked by the browser'; }
};
const logout = async () => { if (dirty) await save(); await api('logout', { method: 'POST' }).catch(() => {}); location.href = 'login'; };
$('#logout').onclick = logout;
$('#pk-exit').onclick = () => { if (!canMeals()) logout(); else location.hash = isParent() ? 'lunchbox' : 'dinners'; };
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', ev => { if (dirty || saving) { save(); ev.preventDefault(); } });

// ---------- notifications ----------
// Each browser signs up separately. On iPhone and iPad that only works once the planner has been
// added to the Home Screen and opened from there.
let pushInfo = null, swReg = null, nfSub = null;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
const b64ToBytes = s => { const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const deviceLabel = () => (isIOS ? (/iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone') : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.platform) ? 'Mac' : /Win/.test(navigator.platform) ? 'Windows' : 'Browser');
async function drawNotif() {
  const status = $('#nf-status'), tog = $('#nf-toggle'), help = $('#nf-help'), test = $('#nf-test');
  const r = await api('api/push').catch(() => null);
  pushInfo = r?.ok ? r.body : null;
  $('#nf-picks-row').hidden = !pushInfo?.canHearPicks;
  $('#nf-picks').checked = !!pushInfo?.prefs?.picks;
  help.textContent = canMeals() ? '' : "You'll get a reminder when it's time to pick your lunches, if it's switched on for you.";
  tog.hidden = test.hidden = true;
  if (!pushInfo?.enabled) { status.textContent = "Notifications aren't set up on this planner yet."; return; }
  if (!pushSupported()) {
    status.textContent = isIOS && !standalone() ? 'On iPhone and iPad, notifications only work from the Home Screen.' : "This browser can't show notifications.";
    if (isIOS) help.textContent = 'Tap the Share button, choose "Add to Home Screen", then open the planner from your Home Screen and come back here.';
    return;
  }
  const reg = swReg || await navigator.serviceWorker.ready;
  nfSub = await reg.pushManager.getSubscription().catch(() => null);
  tog.hidden = false;
  tog.textContent = nfSub ? 'Turn off for this device' : 'Turn on for this device';
  test.hidden = !nfSub;
  status.textContent = nfSub ? 'On for this device.' : Notification.permission === 'denied' ? 'Notifications are blocked for this site in your browser or phone settings.' : 'Off for this device.';
}
$('#notifbtn').onclick = () => { $('#notif').showModal(); drawNotif(); };
$('#nf-close').onclick = () => $('#notif').close();
$('#nf-toggle').onclick = async () => {
  if (nfSub) {
    await api('api/push/devices', { method: 'DELETE', body: JSON.stringify({ endpoint: nfSub.endpoint }) }).catch(() => {});
    await nfSub.unsubscribe().catch(() => {});
    return drawNotif();
  }
  // Ask straight away, while this still counts as the tap (Safari insists).
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return drawNotif();
  try {
    const reg = swReg || await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(pushInfo.publicKey) });
    const r = await api('api/push/devices', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), label: deviceLabel() }) });
    if (!r.ok) { await sub.unsubscribe(); $('#nf-status').textContent = r.body.error || "Couldn't turn notifications on."; return; }
    // Planners almost always want to hear about picks; they can untick it.
    if (pushInfo.canHearPicks && pushInfo.prefs?.picks === undefined) await api('api/push/prefs', { method: 'PATCH', body: JSON.stringify({ picks: true }) });
  } catch (x) { $('#nf-status').textContent = "Couldn't turn notifications on: " + x.message; return; }
  drawNotif();
};
$('#nf-picks').onchange = async ev => {
  const r = await api('api/push/prefs', { method: 'PATCH', body: JSON.stringify({ picks: ev.target.checked }) }).catch(() => null);
  if (!r?.ok) { ev.target.checked = !ev.target.checked; $('#nf-status').textContent = r?.body?.error || 'Could not save that.'; }
};
$('#nf-test').onclick = async () => {
  const r = await api('api/push/test', { method: 'POST' }).catch(() => null);
  $('#nf-status').textContent = r?.ok ? (r.body.reached ? 'Test sent. It should arrive in a few seconds.' : "Couldn't reach this device. Try turning notifications off and on again.") : 'Could not send a test.';
};

// ---------- start ----------
function tidyState() {
  state.weeks ||= {}; state.favourites ||= []; state.picked ||= {}; state.eaters ||= [];
  if (!state.eaters.some(e => e.id === sel)) sel = state.eaters[0]?.id || null;
}
(async () => {
  me = (await api('api/me')).body;
  const s = await api('api/state').catch(() => null);
  if (!s || !s.ok || !s.body.state) {
    setMsg('Could not load');
    $('main').insertAdjacentHTML('afterbegin', `<p class="errs" style="list-style:none;padding:0">${s?.body?.error ? esc(s.body.error) : "The plan couldn't be loaded. Try reloading the page in a minute."}</p>`);
    if (isPicker()) { document.body.classList.add('kidmode'); $('.top h1').textContent = 'Lunch picker'; }
    return;
  }
  state = s.body.state; version = s.body.version;
  tidyState();
  if (isPicker() && E()) { snapshotSaved(E()); loadDrafts(E()); }
  setMsg('All changes saved');
  route();
})();
