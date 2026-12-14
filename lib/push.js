// Web push notifications: to the planner on a phone's Home Screen, or in a desktop browser.
//
// Needs a VAPID key pair (make one with `npm run make-push-keys`), passed to createPush().
// Without keys, notifications are simply switched off and everything else works as normal.
//
// The store's 'push' document holds, per login:
//   devices: [{ endpoint, keys: { p256dh, auth }, label, addedAt }]   one per browser that signed up
//   prefs:   { picks: true }                                         wants "X sent their lunches"
import webpush from 'web-push';

// Only send to the browsers' own push services, so a signed-in user can't make the server
// post to an address of their choosing.
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.apple.com', 'notify.windows.com', 'push.services.mozilla.com'];
export function isPushEndpoint(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch { return false; }
}

export function createPush({ publicKey, privateKey, subject } = {}) {
  if (!publicKey || !privateKey) return { enabled: false, publicKey: '', send: async () => { throw new Error('Notifications are not set up.'); } };
  const vapidDetails = { subject: subject || 'mailto:planner@example.com', publicKey, privateKey };
  return {
    enabled: true,
    publicKey,
    send: (device, payload) => webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys }, JSON.stringify(payload), { TTL: 12 * 3600, vapidDetails, timeout: 8000 })
  };
}

/** Checks and tidies a PushSubscription (as sent by the browser). Returns it, or null. */
export function cleanSubscription(sub) {
  const ok = sub && typeof sub.endpoint === 'string' && sub.endpoint.length < 1000 && isPushEndpoint(sub.endpoint)
    && sub.keys && typeof sub.keys.p256dh === 'string' && sub.keys.p256dh.length < 200 && typeof sub.keys.auth === 'string' && sub.keys.auth.length < 100;
  return ok ? { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } } : null;
}

export function addDevice(store, login, sub, label = '') {
  return store.updatePush(p => {
    const list = (p.devices[login] || []).filter(d => d.endpoint !== sub.endpoint);
    p.devices[login] = [...list, { ...sub, label: String(label).slice(0, 60), addedAt: new Date().toISOString() }].slice(-10);
    return p;
  });
}

export function removeDevice(store, login, endpoint) {
  return store.updatePush(p => {
    p.devices[login] = (p.devices[login] || []).filter(d => d.endpoint !== endpoint);
    if (!p.devices[login].length) delete p.devices[login];
    return p;
  });
}

export function setPrefs(store, login, prefs) {
  return store.updatePush(p => {
    p.prefs[login] = { ...(p.prefs[login] || {}), ...(prefs.picks !== undefined ? { picks: !!prefs.picks } : {}) };
    return p;
  });
}

/**
 * Sends payload to every device of each login. Never throws: failures are logged, and devices
 * the push service says are gone (404/410) are removed. Returns how many devices it reached.
 */
export async function notify(store, push, logins, payload) {
  if (!push?.enabled || !logins.length) return 0;
  const doc = await store.getPush();
  const jobs = logins.flatMap(login => (doc.devices[login] || []).map(d => ({ login, d })));
  const gone = [];
  const results = await Promise.allSettled(jobs.map(({ d }) => push.send(d, payload)));
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') return;
    const code = r.reason?.statusCode;
    if (code === 404 || code === 410) gone.push(jobs[i]);
    else console.error('Push failed:', code || '', r.reason?.message || r.reason);
  });
  if (gone.length) {
    await store.updatePush(p => {
      for (const { login, d } of gone) p.devices[login] = (p.devices[login] || []).filter(x => x.endpoint !== d.endpoint);
      return p;
    }).catch(e => console.error('Could not tidy push devices:', e.message));
  }
  return results.filter(r => r.status === 'fulfilled').length;
}

/** "Huey picked his lunches for the week of 14 Dec" plus a short day-by-day summary. */
export function picksMessage(eater, weekLabel, boxes, updated, skip = []) {
  const who = eater.name || 'Someone';
  const days = (eater.days || []).filter(d => !skip.includes(d)).map(d => {
    const b = boxes[d] || {};
    const main = [b.starch, b.protein].filter(Boolean).join(' & ');
    return main ? `${d[0].toUpperCase()}${d.slice(1)} ${main.toLowerCase()}` : '';
  }).filter(Boolean);
  return {
    title: `${who} ${updated ? 'changed' : 'picked'} their lunches`,
    body: `For the week of ${weekLabel}: ${days.join(', ')}.`,
    tag: `picks-${eater.id}`
  };
}
