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
  // 写真を小さくしてから送る。順位表のあたりを拡大したものも付ける。turn は回す向き(縦長のスクショは中身が横倒しのことがある)
  async function shrink(f, turn) {
    let b; try { b = await createImageBitmap(f); } catch { throw { code: 'image_rejected' }; }
    const W = turn ? b.height : b.width, H = turn ? b.width : b.height;
    const cut = (x, y, w, h) => {
      const k = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      g.scale(k, k); g.translate(-x, -y); g.translate(W / 2, H / 2); g.rotate(turn * Math.PI / 2); g.drawImage(b, -b.width / 2, -b.height / 2); return c.toDataURL('image/jpeg', .85);
    };
    const out = [cut(0, 0, W, H)];
    if (W > H * 1.2) out.push(cut(W * .34, 0, W * .58, H * .8));
    b.close?.(); return out;
  }
  const tall = async f => { try { const b = await createImageBitmap(f), t = b.height > b.width * 1.2; b.close?.(); return t; } catch { throw { code: 'image_rejected' }; } };
  const fits = ps => [3, 4].includes(ps.length) && ps.reduce((a, x) => a + x.score, 0) === (ps.length === 3 ? 105000 : 100000);
  const sample = {
    limits: async () => ({ images: { maxCount: 1 } }),
    async json(ask, { images, signal }) {
      let best = null;
      for (const turn of await tall(images[0]) ? [-1, 1, 0] : [0]) {
        const pic = await shrink(images[0], turn);
        if (signal.aborted) throw { code: 'cancelled' };
        let ps; try { ps = (await call('read', { images: pic }, signal)).players; } catch (e) { if (best && e.code !== 'cancelled') break; throw e; }
        if (!best || fits(ps) || ps.length > best.length) best = ps;
        if (fits(ps)) break;
      }
      return [{ image: 1, players: best }];
    },
  };
  // ホーム画面に追加
  let ask = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; });
  const UA = navigator.userAgent, home = {
    done: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    inApp: /\bLine\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(UA),
    ios: /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1),
    android: /Android/.test(UA),
    ready: () => !!ask,
    async add() { const a = ask; ask = null; if (!a) return false; await a.prompt(); return (await a.userChoice).outcome === 'accepted'; },
  };
  window.sanma = {
    home,
    login: pass => call('login', { pass }).then(() => '', e => ({ wrong: '合言葉が違います', wait: '何度も間違えたので、10分ほど待ってください', setup: '準備がまだ終わっていません' }[e.code] || '通信できません。もう一度お試しください')),
    logout: () => call('logout', {}).catch(() => 0),
    open: () => call('docs?since=999999999').then(() => true, () => false),
  };
  window.claude = { use: async n => n === 'db' ? db : n === 'downloads' ? downloads : n === 'sample' ? sample : null };
})();
// ---- BGM(この場で音を作って鳴らす、このアプリのための曲) ----
(() => {
  const BPM = 92, B = 60 / BPM, BAR = B * 4, hz = n => 440 * 2 ** ((n - 69) / 12);
  // [低音, 和音]。前半8小節と後半8小節
  const CH = [[38, 57, 60, 65], [34, 58, 62, 65], [31, 58, 62, 67], [33, 57, 62, 64], [38, 57, 60, 65], [36, 55, 60, 64], [34, 58, 62, 65], [33, 57, 61, 64],
    [34, 58, 62, 65], [36, 55, 60, 64], [33, 57, 60, 64], [38, 57, 62, 65], [31, 58, 62, 67], [36, 55, 60, 64], [29, 57, 60, 65], [33, 57, 61, 64]];
  // 旋律 [拍, 音]
  const ME = [
    [[0, 74], [1, 77], [1.5, 79], [2, 81]], [[0, 79], [.5, 77], [1, 74], [2.5, 72], [3, 74]], [[0, 77], [1, 79], [2, 82], [3, 79]], [[0, 76], [1.5, 74], [2, 76]],
    [[0, 74], [1, 77], [1.5, 79], [2, 81], [3, 84]], [[0, 79], [1, 76], [2, 72], [3, 76]], [[0, 77], [.5, 74], [1, 70], [2, 74], [3, 77]], [[0, 76], [2, 73], [3, 76]],
    [[0, 82], [1.5, 81], [2, 77]], [[0, 79], [1.5, 77], [2, 76]], [[0, 72], [.5, 76], [1, 79], [2, 76]], [[0, 77], [1, 74], [2, 69]],
    [[0, 70], [.5, 74], [1, 77], [2, 79], [3, 82]], [[0, 79], [1, 76], [2, 79], [3, 84]], [[0, 81], [1, 77], [2, 72], [3, 77]], [[0, 76], [1, 73], [2, 69]]];
  const cache = new Map();
  // 弦をはじいた音
  function pluck(ac, n, soft) {
    const k = n + (soft ? 's' : ''); if (cache.has(k)) return cache.get(k);
    const sr = ac.sampleRate, N = Math.round(sr / hz(n)), len = Math.round(sr * (soft ? 1.1 : 1.9)), buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0), l = new Float32Array(N);
    let y = 0, seed = n * 7919; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1, a = soft ? .25 : .6;
    for (let i = 0; i < N; i++) l[i] = y += a * (rnd() - y);
    const m = l.reduce((p, q) => p + q, 0) / N; let pk = 0; for (let i = 0; i < N; i++) { l[i] -= m; pk = Math.max(pk, Math.abs(l[i])); }
    const f = Math.exp(-6.9 / (hz(n) * (soft ? 1.3 : 2.6)));
    for (let i = 0, p = 0; i < len; i++) { const q = (p + 1) % N, v = l[p]; d[i] = v / pk * Math.min(1, (len - i) / (sr * .08)); l[p] = f * (.5 * v + .5 * l[q]); p = q; }
    cache.set(k, buf); return buf;
  }
  let hiss = null;
  const noise = ac => { if (hiss) return hiss; hiss = ac.createBuffer(1, ac.sampleRate * .1, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return hiss; };
  function rig(ac) {
    const out = ac.createGain(), c = ac.createDynamicsCompressor(), e = ac.createDelay(1), g = ac.createGain(), lp = ac.createBiquadFilter(), send = ac.createGain();
    c.threshold.value = -14; c.ratio.value = 3; out.connect(c).connect(ac.destination);
    e.delayTime.value = B * .75; g.gain.value = .32; lp.type = 'lowpass'; lp.frequency.value = 2200; send.connect(e).connect(lp).connect(g).connect(e); lp.connect(out);
    return { out, send };
  }
  function bar(ac, { out, send }, i, t) {
    const [bass, ...ch] = CH[i % 16], round = Math.floor(i / 16) % 3;
    const env = (v, t, a, d) => { const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + d); return g; };
    const str = (n, t, v, soft) => { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = pluck(ac, n, soft); s.playbackRate.value = hz(n) * (Math.round(ac.sampleRate / hz(n)) - .5) / ac.sampleRate; g.gain.value = v; s.connect(g).connect(out); if (!soft) { const w = ac.createGain(); w.gain.value = .3; g.connect(w).connect(send); } s.start(t); };
    const tone = (type, f, t, v, a, d, to) => { const o = ac.createOscillator(), g = env(v, t, a, d); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + .12); o.connect(g).connect(out); o.start(t); o.stop(t + d + .05); };
    const tick = (t, f, v, d) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = env(v, t, .001, d); s.buffer = noise(ac); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 3; s.connect(b).connect(g).connect(out); s.start(t); s.stop(t + .1); };
    ch.forEach(n => tone('triangle', hz(n), t, .028, .5, BAR + .3));
    [0, 1.5, 2.5].forEach((b, k) => tone('triangle', hz(bass + (k === 1 ? 12 : 0)), t + b * B, k ? .12 : .2, .01, .8));
    [0, 1, 2, 1, 0, 2, 1, 2].forEach((c, k) => str(ch[c] + (k > 3 && round === 1 ? 12 : 0), t + k * B / 2, k % 2 ? .07 : .1, true));
    if (round < 2 || i % 16 > 7) ME[i % 16].forEach(([b, n]) => str(n - (round === 1 && i % 16 < 8 ? 12 : 0), t + b * B, .3));
    [0, 2.5].forEach((b, k) => tone('sine', 110, t + b * B, k ? .16 : .26, .003, .3, 48));
    [1, 3].forEach(b => tick(t + b * B, 1900, .3, .05));
    for (let k = 0; k < 8; k++) tick(t + k * B / 2, 7000, k % 2 ? .07 : .035, .035);
  }
  let ac = null, r = null, next = 0, i = 0, wait = !!document.getElementById('splash'), intro = null; // wait:起動画面の間は曲を流さない
  const mem = { get: () => { try { return localStorage.getItem('sanma-bgm') !== '0'; } catch { return true; } }, set: v => { try { localStorage.setItem('sanma-bgm', v ? '1' : '0'); } catch { } } };
  let on = mem.get(); const btn = () => document.getElementById('bgm');
  // 起動画面の音。KING GAMES のほかのゲームと同じもの
  function introOn(a) { if (intro || !wait) return; const N=n=>440*Math.pow(2,(n-69)/12),g=a.createGain();g.gain.value=1;g.connect(a.destination);intro=g;
  const T=(t,d,f,ty,v,to)=>{const o=a.createOscillator(),e=a.createGain(),n=a.currentTime+t;o.type=ty;o.frequency.setValueAtTime(f,n);if(to)o.frequency.exponentialRampToValueAtTime(to,n+d);e.gain.setValueAtTime(.0001,n);e.gain.exponentialRampToValueAtTime(v,n+Math.min(.4,d*.3));e.gain.exponentialRampToValueAtTime(.0001,n+d);o.connect(e).connect(g);o.start(n);o.stop(n+d+.05)};
  [[48,55,60,64],[45,52,57,64],[41,48,53,60],[43,50,55,62]].forEach((ch,i)=>ch.forEach(n=>T(i*1.6,2.2,N(n),'triangle',.035)));
  T(0,6.4,N(36),'sine',.12);
  for(let i=0;i<26;i++){const n=[72,76,79,84,88,91,96][i%7]+(i>13?12:0);T(.25+i*.22,.5,N(n),'sine',.02+.012*(i/26))}
  T(4.6,2.2,N(84),'sine',.03,N(96)); }
  function fanfare(a) { const ctx = () => a; function tone(t,dur,freq,type,gain,to){const a=ctx();if(!a)return;const o=a.createOscillator(),g=a.createGain(),n=a.currentTime+t;o.type=type;o.frequency.setValueAtTime(freq,n);if(to)o.frequency.exponentialRampToValueAtTime(to,n+dur);g.gain.setValueAtTime(0.0001,n);g.gain.exponentialRampToValueAtTime(gain,n+0.01);g.gain.exponentialRampToValueAtTime(0.0001,n+dur);o.connect(g).connect(a.destination);o.start(n);o.stop(n+dur+0.02)}
    if (intro) { try { intro.gain.setTargetAtTime(0, a.currentTime, .08); } catch { } }
    const N=n=>440*Math.pow(2,(n-69)/12);
  [[0,67],[.11,67],[.22,67],[.36,72]].forEach(([t,n])=>{tone(t,.16,N(n),'square',.07);tone(t,.16,N(n-12),'sawtooth',.04)});
  tone(.52,1.6,N(72),'sawtooth',.06);tone(.52,1.6,N(76),'square',.045);tone(.52,1.6,N(79),'square',.045);tone(.52,1.8,N(84),'triangle',.08);tone(.52,1.8,N(48),'triangle',.16);
  [0,1,2,3,4,5,6,7].forEach(k=>tone(.6+k*.07,.35,N(84+[0,4,7,12,16,19,24,28][k]),'sine',.05));
  try{const len=Math.floor(a.sampleRate*1.4),bf=a.createBuffer(1,len,a.sampleRate),d=bf.getChannelData(0);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.2);
    const src=a.createBufferSource();src.buffer=bf;const f=a.createBiquadFilter();f.type='highpass';f.frequency.value=4500;const g=a.createGain();g.gain.value=.12;src.connect(f).connect(g).connect(a.destination);src.start(a.currentTime+.52)}catch(e){}
  tone(.52,.5,110,'sine',.35,40) }
  function jingle() {
    if (!on) { wait = false; return; }
    wake(); if (!ac) { wait = false; return; }
    const a = ac, go = () => { if (!wait) return; fanfare(a); wait = false; next = a.currentTime + 4.1; };
    a.state === 'running' ? go() : a.resume().then(go).catch(() => { wait = false; });
  }
  // 端末が許せば、押す前から前奏を流す
  addEventListener('load', () => { if (!on || !wait) return; wake(); if (ac?.state === 'running') introOn(ac); });
  function wake() {
    if (!on || document.hidden) return;
    try {
      if (!ac) {
        const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
        try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { }
        ac = new A(); r = rig(ac); r.out.gain.value = 0; next = ac.currentTime + .15;
        setInterval(() => { if (ac.state !== 'running' || !on || wait) return; if (next < ac.currentTime) next = ac.currentTime + .05; while (next < ac.currentTime + 1.2) { bar(ac, r, i++, next); next += BAR; } }, 200);
      }
      if (ac.state !== 'running') ac.resume().catch(() => 0);
      r.out.gain.cancelScheduledValues(ac.currentTime); r.out.gain.setTargetAtTime(.95, ac.currentTime, .4);
    } catch { }
  }
  const hush = () => ac?.suspend().catch(() => 0);
  const draw = () => { const b = btn(); if (!b) return; b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'BGMを止める' : 'BGMを流す'); b.innerHTML = `<svg viewBox="0 0 24 24" style="width:24px;height:24px;display:block" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/>${on ? '<path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a8 8 0 0 1 0 11"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5"/>'}</svg>`; };
  addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button'); b.id = 'bgm'; b.type = 'button';
    b.style.cssText = 'width:44px;padding:0;display:grid;place-items:center;background:none;border:0;color:#fff;flex:none';
    b.addEventListener('click', e => { e.stopPropagation(); on = !on; mem.set(on); draw(); wait = false; on ? wake() : hush(); });
    document.getElementById('lob').before(b); draw();
  });
  // 音は、最初に画面を押したときから鳴る(スマホの決まり)
  for (const k of ['pointerup', 'keydown']) addEventListener(k, e => { if (!e.target.closest?.('#bgm') && ac?.state !== 'running') wake(); }, true);
  document.addEventListener('visibilitychange', () => document.hidden ? hush() : ac && wake());
  window.sanmaBgm = { jingle, fanfare, introOn, rig, bar, BAR, state: () => ac?.state };
})();
