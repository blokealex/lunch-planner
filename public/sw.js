// Shows the meal planner's notifications, and opens the planner when one is tapped.
// Served from the planner's root (e.g. /lunch/sw.js) so it covers every page of it.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Meal planner', {
    body: data.body || '',
    tag: data.tag,
    icon: new URL('assets/icons/icon-192.png', self.registration.scope).href,
    badge: new URL('assets/icons/badge-96.png', self.registration.scope).href,
    data: { url: new URL(data.url || 'app', self.registration.scope).href }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || self.registration.scope;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = open.find(c => c.url.startsWith(self.registration.scope));
    if (mine) { await mine.navigate(url).catch(() => {}); return mine.focus(); }
    return self.clients.openWindow(url);
  })());
});
