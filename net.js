// みんなで使う版の保存先。app.js からは Claude 版と同じ形で使える
(() => {
  const docs = new Map(), subs = [];
  let rev = 0, busy = null, timer = null, lost = 0;
  const call = async (path, body, signal) => {
    let r;
    try { r = await fetch('/api/' + path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-sanma': '1' }, body: JSON.stringify(body), signal }); }
    catch { throw signal?.aborted ? { code: 'cancelled' } :  { code: 'unavailable' }; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw { code: j.code || 'unavailable' };
    return j;
  };
  const snap = c => ({ docs: [...docs].filter(([p]) => p.startsWith(c + '/')).map(([p, d]) => ({ id: p.slice(c.length + 1), data: () => d })), metadata: { fromCache: false } });
  const tell = only => subs.forEach(s => (!only || only.has(s.c)) && s.f(snap(s.c)));
  function pull(first) {
    return busy ||= (async () => {
      try {
        const j = await call('docs?since=' + rev), ch = new Set();
        rev = j.rev; lost = 0;
        for (const [p, d] of j.docs) { d ? docs.set(p, d) : docs.delete(p); ch.add(p.split('/')[0]); }
        window.sanma.online?.(true);
        if (first) tell(); else if (ch.size) tell(ch);
      } catch (e) {
        if (e.code === 'locked') { clearInterval(timer); subs.forEach(s => s.e?.(e)); }
        else if (++lost > 2) window.sanma.online?.(false);
        if (first) throw e;
      } finally { busy = null; }
    })();
  }
  const fresh = async () => { if (busy) await busy.catch(() => 0); await pull(); };
  const db = {
    doc: path => Object.fromEntries(['set', 'update', 'delete'].map(how => [how, async data => { await call('write', { path, how, data }); await fresh(); }])),
    collection: c => ({
      onSnapshot(f, e) {
        subs.push({ c, f, e });
        if (subs.length === 3) {
          const go = () => pull(true).catch(() => setTimeout(go, 3000)); go();
          timer = setInterval(() => document.visibilityState === 'visible' && pull(), 4000);
          document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pull());
        }
      },
    }),
  };
  const downloads = {
    async save({ filename, data }) {
      const b = data instanceof Blob ? data : new Blob([data]), f = new File([b], filename, { type: b.type || 'text/csv' });
      if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) {
        try { await navigator.share({ files: [f] }); } catch (e) { throw { code: e.name === 'AbortError' ? 'declined' : 'unavailable' }; }
        return;
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  };
  // 写真を小さくしてから送る。横長なら、順位表のあたりを拡大したものも付ける
  async function shrink(f) {
    let b; try { b = await createImageBitmap(f); } catch { throw { code: 'image_rejected' }; }
    const cut = (x, y, w, h) => { const k = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(b, x, y, w, h, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .85); };
    const W = b.width, H = b.height, out = [cut(0, 0, W, H)];
    if (W > H * 1.2) out.push(cut(W * .4, 0, W * .52, H * .8));
    b.close?.(); return out;
  }
  const sample = {
    limits: async () => ({ images: { maxCount: 1 } }),
    async json(ask, { images, signal }) {
      const pic = await shrink(images[0]);
      if (signal.aborted) throw { code: 'cancelled' };
      const j = await call('read', { images: pic }, signal);
      return [{ image: 1, players: j.players }];
    },
  };
  window.sanma = {
    login: pass => call('login', { pass }).then(() => '', e => ({ wrong: '合言葉が違います', wait: '何度も間違えたので、10分ほど待ってください', setup: '準備がまだ終わっていません' }[e.code] || '通信できません。もう一度お試しください')),
    logout: () => call('logout', {}).catch(() => 0),
    open: () => call('docs?since=999999999').then(() => true, () => false),
  };
  window.claude = { use: async n => n === 'db' ? db : n === 'downloads' ? downloads : n === 'sample' ? sample : null };
})();
