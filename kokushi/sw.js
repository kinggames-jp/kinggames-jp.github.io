/* 国試クイズ：ホーム画面アプリ用。/kokushi/ だけを受け持つ（診断ジョンのsw.jsとは別）。
   画面（index.html）は最新版を優先し、電波がないときは前回の版を使う。
   問題データ（data/）と画像（img/）は一度読んだら端末に残して使い回す（通信量を減らすため）。
   データを直したときは、下の C の番号を上げると全員が新しいデータを読み直す。 */
const C='kokushi-v2';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./apple-touch-icon.png']).catch(()=>{})))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('kokushi-')&&k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const keep=(req,r)=>{if(r&&r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(req,cp)).catch(()=>{})}return r};
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.pathname.startsWith('/kokushi/'))return;
  if(/^\/kokushi\/(img|data)\//.test(u.pathname)){
    e.respondWith(caches.match(e.request).then(m=>m||fetch(e.request).then(r=>keep(e.request,r))));return}
  e.respondWith(fetch(e.request).then(r=>keep(e.request,r)).catch(()=>caches.match(e.request).then(m=>m||caches.match('./index.html'))))});
