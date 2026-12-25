// 電波がないときに画面を開くための控え。つながるときは、いつも新しい方を使う
const C = 'sanma-1', SHELL = ['/', '/icon-192.png', '/icon-180.png', '/manifest.webmanifest'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET') return;
  if (/^fonts\.g(oogleapis|static)\.com$/.test(u.host)) {
    return e.respondWith(caches.open(C).then(async c => (await c.match(q)) || fetch(q).then(r => { if (r.ok || r.type === 'opaque') c.put(q, r.clone()); return r; })));
  }
  if (u.origin !== location.origin || u.pathname.startsWith('/api/') || !(u.pathname === '/' || SHELL.includes(u.pathname))) return;
  e.respondWith((async () => {
    const c = await caches.open(C), old = await c.match(u.pathname);
    const net = fetch(q).then(r => { if (r.ok) c.put(u.pathname, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => 0);
    const r = await Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, 4000, null))]);
    return r?.ok ? r : old;
  })());
});
