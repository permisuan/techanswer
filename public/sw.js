// Push, plus an offline copy of the app shell. Network first: online, every
// page and file comes from the server as before; the cache is only used when
// the network fails. /api/* (data, photos) is never cached.
const CACHE = 'ta-shell-v2';
const SHELL = ['/', '/admin', '/expert', '/common.js', '/staff.js', '/style.css', '/manifest.webmanifest', '/admin.webmanifest', '/expert.webmanifest',
  '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  // One file failing must not stop the worker (and push) from installing.
  await Promise.all(SHELL.map(async u => {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok && !r.redirected) await c.put(u, r); } catch {}
  }));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const nav = req.mode === 'navigate';
  // Pages serves /admin.html as /admin; both names share one cache entry.
  const page = /^\/(admin|expert)(\.html)?\/?$/.exec(url.pathname);
  const key = nav ? (page ? '/' + page[1] : url.pathname === '/' || url.pathname === '/index.html' ? '/' : null)
                  : SHELL.includes(url.pathname) ? url.pathname : null;
  if (!key) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(req);
      if (r.ok && !r.redirected && r.type === 'basic') {
        const copy = r.clone();
        e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)).catch(() => {}));
      }
      return r;
    } catch (err) {
      const hit = await caches.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});

// Pushes carry no payload; the text comes from the API with this phone's
// login cookie.
self.addEventListener('push', e => e.waitUntil((async () => {
  // Open pages refresh their chat or list at once.
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const w of wins) w.postMessage({ type: 'ta-update' });
  let n = { title: 'Tech Answer', body: 'New update', url: '/' };
  try {
    const r = await fetch('/api/notify/latest', { credentials: 'same-origin', cache: 'no-store' });
    if (r.ok) n = await r.json();
  } catch {}
  // That chat is on screen already: Chrome allows skipping the notification.
  // Safari cancels the subscription after pushes without one, so Apple always shows it.
  const ua = self.navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && !/Chrome|Chromium|Firefox|Edg/.test(ua));
  const target = new URL(n.url, self.location.origin);
  if (!apple && wins.some(w => { const u = new URL(w.url); return w.visibilityState === 'visible' && w.focused && u.pathname === target.pathname && u.hash === target.hash; })) return;
  // renotify: a second message on the same ticket replaces the first and still alerts.
  await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, renotify: !!n.tag, data: { url: n.url }, icon: '/icon-192.png', badge: '/icon-192.png' });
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
