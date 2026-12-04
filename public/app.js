import { DAYS, SCHOOL_DAYS, NEED, GROUPS, NUT, isTreat, menuFor, blockedReason, dateKey, fromKey, mondayOf, shiftKey } from './rules.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DN = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const KID = [['starch', 'Starchy food', 'bread, wrap, pasta…'], ['protein', 'Protein', 'ham, egg, hummus…'], ['veg', 'Veg or salad', 'carrot sticks…'], ['fruit', 'Fruit', 'apple, grapes…'], ['dairy', 'Dairy', 'yoghurt, cheese…'], ['extra', 'Extra (optional)', 'popcorn, rice cakes…']];
const ME = [['main', 'Main', 'sandwich, salad, leftovers…'], ['veg', 'Veg or salad', ''], ['fruit', 'Fruit', ''], ['extra', 'Snack (optional)', '']];
const PK = { starch: 'Bread, pasta or rice', protein: 'Protein (keeps you full)', veg: 'A veg', fruit: 'A fruit', dairy: 'Something dairy (strong bones)', extra: 'Anything extra? (optional)' };
const MAIN_SUG = ['Leftovers', 'Soup', 'Jacket potato', 'Salad bowl', 'Sandwich', 'Wrap', 'Pasta salad', 'Omelette'];
const COMBOS = [
  { starch: 'Wholemeal wrap', protein: 'Chicken', veg: 'Pepper strips', fruit: 'Grapes', dairy: 'Cheese cubes' },
  { starch: 'Pasta salad', protein: 'Tuna & sweetcorn', veg: 'Cherry tomatoes', fruit: 'Satsuma', dairy: 'Yoghurt pot' },
  { starch: 'Pitta pocket', protein: 'Hummus', veg: 'Carrot & cucumber sticks', fruit: 'Strawberries', dairy: 'Mini Babybel' },
  { starch: 'Mini bagel', protein: 'Egg mayo', veg: 'Cucumber sticks', fruit: 'Pear', dairy: 'Yoghurt pot', extra: 'Breadsticks' },
  { starch: 'Couscous salad', protein: 'Falafel', veg: 'Cherry tomatoes', fruit: 'Melon chunks', dairy: 'Cheese string' },
  { starch: 'Cold pizza slice', protein: 'Chicken', veg: 'Sugar snap peas', fruit: 'Kiwi', dairy: 'Yoghurt pot' },
  { starch: 'Rice salad', protein: 'Salmon', veg: 'Sweetcorn', fruit: 'Pineapple chunks', dairy: 'Cheese cubes' },
  { starch: 'Oatcakes', protein: 'Turkey slices', veg: 'Celery sticks', fruit: 'Apple slices', dairy: 'Cheese cubes' },
  { starch: 'Potato salad', protein: 'Hard-boiled egg', veg: 'Beetroot', fruit: 'Banana', dairy: 'Cheese cubes' },
  { starch: 'Wholemeal roll', protein: 'Ham', veg: 'Lettuce & cucumber', fruit: 'Blueberries', dairy: 'Greek yoghurt', extra: 'Malt loaf slice' },
  { starch: 'Wholemeal sandwich', protein: 'Three-bean salad', veg: 'Carrot sticks', fruit: 'Peaches in juice', dairy: 'Cheese string', extra: 'Plain popcorn' }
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
const isChild = () => me?.role === 'child';

const week = (k = wk) => { const w = state.weeks[k] ||= {}; w.dinners ||= {}; w.kid ||= {}; w.me ||= {}; w.got ||= []; w.more ||= []; return w; };
const dateOf = (day, k = wk) => { const d = fromKey(k); d.setDate(d.getDate() + DAYS.indexOf(day)); return d; };
const short = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dislikeWords = () => (state.dislikes || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const txt = b => Object.values(b || {}).filter(v => typeof v === 'string').join(' ');
const label = g => ({ starch: 'starchy food', protein: 'protein', veg: 'veg', fruit: 'fruit', dairy: 'dairy', main: 'a main' }[g] || g);

function setMsg(t) { $('#savemsg').textContent = t; }
function markDirty() {
  if (isChild()) return;
  dirty = true; setMsg('Saving…');
  clearTimeout(saveTimer); saveTimer = setTimeout(save, 800);
}
async function save() {
  if (saving) { saveTimer = setTimeout(save, 400); return; }
  if (!dirty) return;
  saving = true; dirty = false;
  const r = await api('api/state', { method: 'PUT', body: JSON.stringify({ version, state }) }).catch(() => null);
  saving = false;
  if (!r) { dirty = true; setMsg('Offline: not saved yet'); saveTimer = setTimeout(save, 5000); return; }
  if (r.ok) { version = r.body.version; setMsg(dirty ? 'Saving…' : 'All changes saved'); return; }
  if (r.status === 409) { state = r.body.state; version = r.body.version; setMsg('Someone else saved; showing their version'); render(); return; }
  setMsg(r.body.error || 'Could not save');
}

// ---------- checks ----------
function checkKid(b) {
  b = b || {};
  const filled = g => (b[g] || '').trim();
  const any = KID.some(([g]) => filled(g));
  const missing = NEED.filter(g => !filled(g));
  const notes = [], all = txt(b), low = all.toLowerCase();
  if (state.nutFree && NUT.test(all)) notes.push(['warn', 'Looks like it contains nuts. Your school is nut-free.']);
  const treat = isTreat(b.extra);
  if (treat) notes.push(['info', 'Counted as a treat this week.']);
  for (const w of dislikeWords()) if (low.includes(w)) notes.push(['warn', `He's not keen on ${w}.`]);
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
function card(scope, day, fields, b) {
  b = b || {};
  return `<article class="box" id="c-${scope}-${day}"><header><h3>${DN[day]} <small style="font:600 14px 'Nunito Sans',sans-serif;color:var(--soft)">${short(dateOf(day))}</small></h3><span class="st" id="s-${scope}-${day}"></span></header>
  <div class="bento ${scope}">${fields.map(([f, l, ph]) => `<label class="cmp${(b[f] || '').trim() ? ' on' : ''}" data-g="${f}" style="--g:var(--${f})"><span>${l}</span><b class="val${(b[f] || '').trim() ? '' : ' ph'}" aria-hidden="true">${esc((b[f] || '').trim() || ph)}</b><input data-s="${scope}" data-d="${day}" data-f="${f}" list="dl-${f}" value="${esc(b[f])}" placeholder="${esc(ph)}" autocomplete="off"></label>`).join('')}</div>
  <ul class="notes" id="n-${scope}-${day}"></ul>
  <div class="acts">${scope === 'kid' ? `<button data-act="suggest" data-d="${day}">Suggest a lunchbox</button>` : `<button data-act="left" data-d="${day}">Use last night's leftovers</button>`}<button class="ghost" data-act="clear" data-s="${scope}" data-d="${day}">Clear</button></div></article>`;
}
function refresh(scope, day) {
  const b = week()[scope][day] || {};
  const r = scope === 'kid' ? checkKid(b) : checkMe(b);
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
function variety(scope, days) {
  const set = new Set();
  for (const d of days) { const b = week()[scope][d] || {}; for (const g of ['veg', 'fruit']) (b[g] || '').split(/,|&|\band\b|\//).map(s => s.trim().toLowerCase()).filter(Boolean).forEach(s => set.add(s)); }
  return set.size;
}
function kidSummary() {
  const days = DAYS.filter(d => state.kidDays.includes(d));
  const rs = days.map(d => checkKid(week().kid[d]));
  const bal = rs.filter(r => r.any && !r.missing.length).length;
  const treats = rs.filter(r => r.treat).length;
  const flags = rs.reduce((n, r) => n + r.notes.filter(x => x[0] === 'warn').length, 0);
  const pk = state.picked?.[wk] ? `<div><b>Chosen</b><small>by ${esc(state.kidName || 'him')} on the picker</small></div>` : '';
  $('#kidsum').innerHTML = pk + `<div><b>${bal} of ${days.length}</b><small>lunchboxes balanced</small></div><div><b>${variety('kid', days)}</b><small>different fruit &amp; veg</small></div><div><b>${treats}</b><small>${treats === 1 ? 'treat' : 'treats'} this week</small></div><div><b>${flags || 'Clear'}</b><small>${flags ? 'things to check' : 'nothing to check'}</small></div>`;
}
function meSummary() {
  const bal = SCHOOL_DAYS.filter(d => { const r = checkMe(week().me[d]); return r.any && !r.missing.length; }).length;
  const planned = SCHOOL_DAYS.filter(d => checkMe(week().me[d]).any).length;
  $('#mesum').innerHTML = `<div><b>${planned} of 5</b><small>workday lunches planned</small></div><div><b>${bal}</b><small>with a main plus fruit or veg</small></div><div><b>${variety('me', SCHOOL_DAYS)}</b><small>different fruit &amp; veg</small></div>`;
}

// ---------- tabs ----------
function renderDatalists() {
  const lists = { ...state.menu, main: MAIN_SUG };
  $('#dls').innerHTML = Object.entries(lists).map(([g, l]) => `<datalist id="dl-${g}">${l.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`).join('') + `<datalist id="dl-fav">${state.favourites.map(f => `<option value="${esc(f.name)}">`).join('')}</datalist>`;
}
function renderLunch() {
  $('#kidname').value = state.kidName || '';
  $('#nutfree').checked = !!state.nutFree;
  $('#dislikes').value = state.dislikes || '';
  $('#treats').value = String(state.treats); $('#maxrep').value = String(state.maxRep);
  $('#menus').innerHTML = GROUPS.map(g => `<label style="--g:var(--${g})">${g === 'extra' ? 'Extras (treats count)' : KID.find(k => k[0] === g)[1]}<textarea data-menu="${g}" aria-label="Choices for ${g}">${esc(state.menu[g].join('\n'))}</textarea></label>`).join('');
  $('#kiddays').innerHTML = SCHOOL_DAYS.map(d => `<button data-act="day" data-d="${d}" aria-pressed="${state.kidDays.includes(d)}">${DN[d].slice(0, 3)}</button>`).join('');
  const days = DAYS.filter(d => state.kidDays.includes(d));
  $('#kidcards').innerHTML = days.length ? days.map(d => card('kid', d, KID, week().kid[d])).join('') : '<p class="empty">Pick which days he takes a packed lunch.</p>';
  days.forEach(d => refresh('kid', d)); kidSummary();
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
function shopItems() {
  const w = week(), out = { Dinners: [], 'Lunchboxes and my lunches': [], Other: [] }, seen = new Set();
  const add = (grp, v) => { v = (v || '').trim(); const k = v.toLowerCase(); if (!v || seen.has(k) || /^(water|leftover)/i.test(v)) return; seen.add(k); out[grp].push(v); };
  DAYS.forEach(d => (w.dinners[d]?.ingr || '').split('\n').forEach(v => add('Dinners', v)));
  state.kidDays.forEach(d => KID.forEach(([g]) => add('Lunchboxes and my lunches', w.kid[d]?.[g])));
  SCHOOL_DAYS.forEach(d => ME.forEach(([g]) => add('Lunchboxes and my lunches', w.me[d]?.[g])));
  w.more.forEach(v => add('Other', v));
  return out;
}
function renderShop() {
  const w = week();
  const html = Object.entries(shopItems()).filter(([, l]) => l.length).map(([g, l]) => `<section><h3>${g}</h3>${l.map(v => { const got = w.got.includes(v.toLowerCase()); return `<label class="${got ? 'got' : ''}"><input type="checkbox" data-act="got" data-v="${esc(v.toLowerCase())}" ${got ? 'checked' : ''}><span>${esc(v)}</span></label>`; }).join('')}</section>`).join('');
  $('#shoplist').innerHTML = html || '<p class="empty">Nothing yet. Plan some dinners and lunches and their ingredients land here.</p>';
}
function renderIdeas() {
  $('#favs').innerHTML = state.favourites.map((f, i) => `<div class="fav"><input data-s="fav" data-d="${i}" data-f="name" value="${esc(f.name)}" placeholder="Dinner name"><textarea data-s="fav" data-d="${i}" data-f="ingr" rows="4" placeholder="Ingredients, one per line">${esc(f.ingr)}</textarea><button class="ghost" data-act="delfav" data-d="${i}">Remove</button></div>`).join('') || '<p class="empty">No favourites yet.</p>';
  $('#combos').innerHTML = COMBOS.map(c => `<div class="combo"><b>${esc(c.starch)} with ${esc(c.protein.toLowerCase())}</b><br>${esc([c.veg, c.fruit, c.dairy, c.extra].filter(Boolean).join(' · '))}</div>`).join('');
}

// ---------- picker ----------
const pkWeek = () => me.nextWeek;
let pkDay = null, pkSent = false;
const pkDone = b => NEED.every(g => (b?.[g] || '').trim());
function keepDraft() { try { localStorage.setItem('lp-picks-' + pkWeek(), JSON.stringify(week(pkWeek()).kid)); } catch (e) {} }
function loadDraft() {
  try { const d = JSON.parse(localStorage.getItem('lp-picks-' + pkWeek()) || 'null'); if (d && !state.picked?.[pkWeek()]) week(pkWeek()).kid = d; } catch (e) {}
}
function renderPick() {
  const tk = pkWeek(), w = week(tk), days = state.kidDays;
  $('#pk-title').textContent = state.kidName ? `${state.kidName}, build your lunches` : 'Build your lunches';
  $('#pk-sub').textContent = `For the week of ${short(fromKey(tk))}. Pick one from every coloured box.`;
  $('#pk-exit').textContent = isChild() ? 'Log out' : 'Back to the planner';
  if (!days.length) { $('#pk-days').innerHTML = ''; $('#pk-body').innerHTML = '<p class="empty">Ask a grown-up to choose your lunch days first.</p>'; $('#pk-foot').innerHTML = ''; return; }
  if (!days.includes(pkDay)) pkDay = days.find(d => !pkDone(w.kid[d])) || days[0];
  $('#pk-days').innerHTML = days.map(d => `<button data-act="pkday" data-d="${d}" aria-pressed="${d === pkDay}">${DN[d]}${pkDone(w.kid[d]) ? ' ✓' : ''}</button>`).join('');
  if (pkSent) { $('#pk-body').innerHTML = `<div class="done">Sent! Your lunches for next week are in the plan.</div>`; $('#pk-foot').innerHTML = ''; $('#pk-errs').innerHTML = ''; return; }
  const box = w.kid[pkDay] || {};
  $('#pk-body').innerHTML = GROUPS.map(g => {
    const cur = box[g] || '';
    const opts = menuFor(state, g).map(o => ({ o, on: o === cur, why: o === cur ? '' : blockedReason(state, w.kid, pkDay, g, o) }));
    const chosen = opts.some(x => x.on);
    const tiles = (g === 'extra' ? [`<button class="tile" data-act="pick" data-g="extra" data-v="" aria-pressed="${!chosen}">No thanks</button>`] : [])
      .concat(opts.map(x => `<button class="tile" data-act="pick" data-g="${g}" data-v="${esc(x.o)}" aria-pressed="${x.on}" ${x.why ? 'disabled' : ''}>${esc(x.o)}${x.why ? `<small>${x.why}</small>` : g === 'extra' && isTreat(x.o) ? '<small>Treat</small>' : ''}</button>`));
    return `<div class="pk-row" style="--g:var(--${g})"><h3>${PK[g]}${chosen && g !== 'extra' ? '<em>✓ done</em>' : ''}</h3><div class="tiles">${tiles.join('')}</div></div>`;
  }).join('');
  const n = NEED.filter(g => (box[g] || '').trim()).length;
  const next = days.find(d => d !== pkDay && !pkDone(w.kid[d]));
  const all = days.every(d => pkDone(w.kid[d]));
  $('#pk-foot').innerHTML = `<span>${DN[pkDay]}: ${n} of 5 picked</span>` +
    (all ? `<button data-act="pksend">Send to Mum or Dad</button>` : n === 5 && next ? `<button data-act="pkday" data-d="${next}">Next: ${DN[next]}</button>` : `<span style="color:var(--soft);font-weight:600">Pick ${NEED.filter(g => !(box[g] || '').trim()).map(label).join(', ')}</span>`);
}
async function sendPicks() {
  const tk = pkWeek(), w = week(tk), picks = Object.fromEntries(state.kidDays.map(d => [d, w.kid[d] || {}]));
  $('#pk-foot').innerHTML = '<span>Sending…</span>';
  const r = await api('api/picks', { method: 'POST', body: JSON.stringify({ week: tk, picks }) }).catch(() => null);
  if (!r) { $('#pk-errs').innerHTML = '<li>No connection. Try again in a moment.</li>'; renderPick(); return; }
  if (!r.ok) { $('#pk-errs').innerHTML = (r.body.errors || [r.body.error || 'Could not send']).map(e => `<li>${esc(e)}</li>`).join(''); renderPick(); return; }
  try { localStorage.removeItem('lp-picks-' + tk); } catch (e) {}
  if (!isChild()) { version = r.body.version; (state.picked ||= {})[tk] = new Date().toISOString(); }
  pkSent = true; renderPick();
}

// ---------- routing ----------
const TABS = ['lunchbox', 'dinners', 'my-lunches', 'shopping', 'ideas', 'pick'];
let tab = 'lunchbox';
function render() {
  const end = fromKey(shiftKey(wk, 6));
  $('#wklabel').textContent = `${short(fromKey(wk))} – ${short(end)}`;
  $('#tabs a[data-tab=lunchbox]').textContent = state.kidName ? `${state.kidName}'s lunchbox` : 'His lunchbox';
  TABS.forEach(t => { $('#p-' + t).hidden = t !== tab; const a = $(`#tabs a[data-tab="${t}"]`); if (!a) return; a.removeAttribute('aria-current'); if (t === tab) a.setAttribute('aria-current', 'page'); });
  document.body.classList.toggle('kidmode', tab === 'pick');
  $('.top h1').textContent = tab === 'pick' ? 'Lunch picker' : 'Family meal planner';
  renderDatalists();
  ({ lunchbox: renderLunch, dinners: renderDinners, 'my-lunches': renderMe, shopping: renderShop, ideas: renderIdeas, pick: renderPick })[tab]();
}
function route() {
  const h = location.hash.slice(1);
  tab = isChild() ? 'pick' : TABS.includes(h) ? h : 'lunchbox';
  if (tab !== 'pick') pkSent = false;
  render();
}

// ---------- events ----------
// The food boxes show a wrapped label until tapped; put the cursor at the end when the field appears.
document.addEventListener('focusin', e => {
  const t = e.target;
  if (t.matches?.('.cmp input')) requestAnimationFrame(() => { const n = t.value.length; try { t.setSelectionRange(n, n); } catch (x) {} });
});
document.addEventListener('input', e => {
  const t = e.target, s = t.dataset.s; if (!s || isChild()) return;
  const d = t.dataset.d, f = t.dataset.f, v = t.type === 'checkbox' ? t.checked : t.value;
  if (s === 'fav') { state.favourites[+d][f] = v; markDirty(); return; }
  const w = week(); (w[s][d] ||= {})[f] = v; markDirty();
  if (s === 'kid' || s === 'me') { refresh(s, d); s === 'kid' ? kidSummary() : meSummary(); }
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
$('#kidname').addEventListener('input', e => { state.kidName = e.target.value.trim(); markDirty(); $('#tabs a[data-tab=lunchbox]').textContent = state.kidName ? `${state.kidName}'s lunchbox` : 'His lunchbox'; });
$('#dislikes').addEventListener('input', e => { state.dislikes = e.target.value; markDirty(); state.kidDays.forEach(d => refresh('kid', d)); kidSummary(); });
$('#nutfree').addEventListener('change', e => { state.nutFree = e.target.checked; markDirty(); state.kidDays.forEach(d => refresh('kid', d)); kidSummary(); });
$('#treats').addEventListener('change', e => { state.treats = +e.target.value; markDirty(); });
$('#maxrep').addEventListener('change', e => { state.maxRep = +e.target.value; markDirty(); });
$('#menus').addEventListener('input', e => { const g = e.target.dataset.menu; if (!g) return; state.menu[g] = e.target.value.split('\n').map(s => s.trim()).filter(Boolean); markDirty(); renderDatalists(); });

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, d = b.dataset.d;
  if (a === 'pick') { const box = (week(pkWeek()).kid[pkDay] ||= {}), g = b.dataset.g; box[g] = box[g] === b.dataset.v && g === 'extra' ? '' : b.dataset.v; $('#pk-errs').innerHTML = ''; keepDraft(); renderPick(); return; }
  if (a === 'pkday') { pkDay = d; renderPick(); scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (a === 'pksend') { sendPicks(); return; }
  if (isChild()) return;
  const w = week();
  if (a === 'day') { const s = new Set(state.kidDays); s.has(d) ? s.delete(d) : s.add(d); state.kidDays = DAYS.filter(x => s.has(x)); markDirty(); renderLunch(); }
  else if (a === 'suggest') {
    const bad = dislikeWords(), used = new Set(state.kidDays.map(x => (w.kid[x]?.starch || '').toLowerCase()));
    let pool = COMBOS.filter(c => !(state.nutFree && NUT.test(txt(c))) && !bad.some(x => txt(c).toLowerCase().includes(x)));
    const fresh = pool.filter(c => !used.has(c.starch.toLowerCase())); if (fresh.length) pool = fresh;
    if (!pool.length) return;
    w.kid[d] = { ...pool[Math.floor(Math.random() * pool.length)] }; markDirty(); renderLunch();
  }
  else if (a === 'left') {
    const prevDay = d === 'mon' ? 'sun' : DAYS[DAYS.indexOf(d) - 1], pk = d === 'mon' ? shiftKey(wk, -7) : wk;
    const din = week(pk).dinners[prevDay];
    (w.me[d] ||= {}).main = din?.meal ? 'Leftover ' + din.meal.charAt(0).toLowerCase() + din.meal.slice(1) : 'Leftovers';
    markDirty(); renderMe();
  }
  else if (a === 'clear') { delete w[b.dataset.s][d]; markDirty(); b.dataset.s === 'kid' ? renderLunch() : renderMe(); }
  else if (a === 'fav') {
    const m = w.dinners[d] || {}; if (!(m.meal || '').trim()) return;
    const ex = state.favourites.find(x => x.name.toLowerCase() === m.meal.trim().toLowerCase());
    if (ex) ex.ingr = m.ingr || ex.ingr; else state.favourites.push({ name: m.meal.trim(), ingr: m.ingr || '' });
    markDirty(); b.textContent = 'Saved ✓'; renderDatalists();
  }
  else if (a === 'delfav') { state.favourites.splice(+d, 1); markDirty(); renderIdeas(); }
  else if (a === 'got') { const v = b.dataset.v, i = w.got.indexOf(v); i < 0 ? w.got.push(v) : w.got.splice(i, 1); b.closest('label').classList.toggle('got', i < 0); markDirty(); }
});

$('#prev').onclick = () => { wk = shiftKey(wk, -7); render(); };
$('#next').onclick = () => { wk = shiftKey(wk, 7); render(); };
$('#today').onclick = () => { wk = dateKey(mondayOf(new Date())); render(); };
$('#copylast').onclick = () => { const last = week(shiftKey(wk, -7)).dinners, w = week(); let n = 0; DAYS.forEach(d => { if (!(w.dinners[d]?.meal || '').trim() && last[d]?.meal) { w.dinners[d] = { ...last[d] }; n++; } }); if (n) { markDirty(); renderDinners(); } };
$('#addfav').onclick = () => { state.favourites.push({ name: '', ingr: '' }); markDirty(); renderIdeas(); const all = document.querySelectorAll('#favs .fav input'); all[all.length - 1]?.focus(); };
const addMore = () => { const i = $('#additem'), v = i.value.trim(); if (!v) return; week().more.push(v); i.value = ''; markDirty(); renderShop(); };
$('#addbtn').onclick = addMore;
$('#additem').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addMore(); } });
$('#copyshop').onclick = async () => {
  const w = week();
  const text = Object.entries(shopItems()).filter(([, l]) => l.length).map(([g, l]) => g + '\n' + l.filter(v => !w.got.includes(v.toLowerCase())).map(v => '- ' + v).join('\n')).join('\n\n');
  try { await navigator.clipboard.writeText(text); $('#copymsg').textContent = 'Copied'; } catch (x) { $('#copymsg').textContent = 'Copy was blocked by the browser'; }
};
const logout = async () => { if (dirty) await save(); await api('logout', { method: 'POST' }).catch(() => {}); location.href = 'login'; };
$('#logout').onclick = logout;
$('#pk-exit').onclick = () => { if (isChild()) logout(); else location.hash = 'lunchbox'; };
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', e => { if (dirty || saving) { save(); e.preventDefault(); } });

// ---------- start ----------
(async () => {
  me = (await api('api/me')).body;
  const s = await api('api/state').catch(() => null);
  if (!s || !s.ok || !s.body.state) {
    setMsg('Could not load');
    $('main').insertAdjacentHTML('afterbegin', `<p class="errs" style="list-style:none;padding:0">The plan couldn't be loaded${s?.body?.error ? `: ${esc(s.body.error)}` : ''}. Try reloading the page in a minute.</p>`);
    return;
  }
  state = s.body.state; version = s.body.version;
  state.weeks ||= {}; state.favourites ||= []; state.picked ||= {}; state.menu ||= {};
  GROUPS.forEach(g => state.menu[g] ||= []);
  if (isChild()) { document.body.classList.add('child'); loadDraft(); }
  setMsg('All changes saved');
  route();
})();
