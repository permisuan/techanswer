// Push only: no caching. Pushes carry no payload; the text comes from the API
// with this phone's login cookie.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => e.waitUntil((async () => {
  let n = { title: 'Tech Answer', body: 'New update', url: '/' };
  try {
    const r = await fetch('/api/notify/latest', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) n = await r.json();
  } catch {}
  await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, data: { url: n.url }, icon: '/icon-192.png', badge: '/icon-192.png' });
})()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if (new URL(w.url).pathname === new URL(url).pathname && 'focus' in w) { await w.navigate(url); return w.focus(); }
    return self.clients.openWindow(url);
  })());
});
