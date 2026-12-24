// 点数計算と統計。画面には触らない(テストしやすいように分離)
const Calc = (() => {
  const RULE = {
    start4: 35000, ret4: 40000, uma4: [20, 10, -10, -20],
    start3: 35000, ret3: 40000, uma3: [20, 0, -20],
    rank3: [1, 2.5, 4], round: 'none', tie: 'seat', tobi: 0, rate: 30, chip: 75,
  };
  const r1 = x => Math.round(x * 10) / 10 + 0;
  const sum = a => a.reduce((x, y) => x + y, 0);
  const avg = a => a.length ? sum(a) / a.length : 0;
  const startOf = (r, n) => n === 3 ? r.start3 : r.start4;

  // 素点を千点単位にする
  function toK(score, how) {
    const s = Math.sign(score), a = Math.abs(score);
    if (how === '56') return s * Math.floor((a + 400) / 1000);
    if (how === '45') return s * Math.floor((a + 500) / 1000);
    return score / 1000;
  }

  // u:'pt' の半荘は、ウマまで足した後のpt。並べ替えて着順を付けるだけ
  function direct(g, r) {
    const n = g.s.length, rankOf = n === 3 ? r.rank3 : [1, 2, 3, 4];
    const rows = g.s.map(([p, v], seat) => ({ p, pt: r1(v), seat })).sort((a, b) => b.pt - a.pt || a.seat - b.seat);
    rows.forEach((x, i) => { x.idx = x.place = i; x.rank = rankOf[i]; });
    return { n, rows };
  }

  // 雀魂の最終点数(1着から順)をptにする。4万点返し、返し点以上は千点未満を切り下げ、未満は切り上げ。
  // ウマは3人なら30/0/-30、4人なら30/10/-10/-30。1着は合計が0になるように決める
  // tobi: [[飛んだ人の位置, 飛ばした人の位置],...]。飛んだ人は-10、飛ばした人は+10
  function jantama(scores, tobi = []) {
    const uma = scores.length === 3 ? [30, 0, -30] : [30, 10, -10, -30];
    const v = scores.map((x, i) => (x >= 40000 ? Math.floor(x / 1000) : Math.ceil(x / 1000)) - 40 + uma[i] + 0);
    v[0] = 0 - sum(v.slice(1));
    for (const [a, b] of tobi) { v[a] -= 10; v[b] += 10; }
    return v;
  }

  // 素点で保存した以前の形式。game: {s:[[選手id,点数],...]席順, tb:[[飛んだ人,飛ばした人],...]}
  function game(g, rule) {
    const r = { ...RULE, ...rule }, n = g.s.length;
    if (g.u === 'pt') return direct(g, r);
    const uma = n === 3 ? r.uma3 : r.uma4, ret = n === 3 ? r.ret3 : r.ret4;
    const rankOf = n === 3 ? r.rank3 : [1, 2, 3, 4];
    const oka = (ret - startOf(r, n)) * n / 1000;
    const rows = g.s.map(([p, score], seat) => ({ p, score, seat }))
      .sort((a, b) => b.score - a.score || a.seat - b.seat);
    rows.forEach((x, i) => {
      x.idx = i;
      const tied = r.tie === 'split' ? rows.map((y, j) => j).filter(j => rows[j].score === x.score) : [i];
      x.rank = avg(tied.map(j => rankOf[j]));
      x.place = avg(tied);
      x.pt = r1(toK(x.score, r.round) - ret / 1000 + avg(tied.map(j => uma[j] + (j === 0 ? oka : 0))));
    });
    // 端数はトップで調整し、必ず合計0にする
    rows[0].pt = r1(-sum(rows.slice(1).map(x => x.pt)));
    if (r.tobi) for (const [a, b] of g.tb || []) {
      const x = rows.find(y => y.p === a), y = rows.find(z => z.p === b);
      if (x && y && x !== y && x.score < 0) { x.pt = r1(x.pt - r.tobi); y.pt = r1(y.pt + r.tobi); }
    }
    return { n, rows };
  }

  const gamesOf = s => Object.entries(s.games || {}).filter(([, g]) => g && Array.isArray(g.s))
    .map(([id, g]) => ({ id, ...g })).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));

  // 1回の開催の合計
  function session(s) {
    const r = { ...RULE, ...s.rule }, t = {};
    const get = p => t[p] ||= { p, pt: 0, games: 0, ranks: [], chips: 0, yen: 0 };
    (s.members || []).forEach(get);
    const games = gamesOf(s).map(g => ({ ...g, res: game(g, r) }));
    for (const g of games) for (const x of g.res.rows) { const y = get(x.p); y.pt = r1(y.pt + x.pt); y.games++; y.ranks.push(x.rank); }
    // sum: 半荘ごとの点数がなく、合計だけ残っている記録。n=打った半荘数、rk=着順の合計
    for (const [p, v] of Object.entries(s.sum || {})) if (v) { const y = get(p); y.pt = r1(y.pt + v.pt); y.games += v.n; y.rk = v.rk; }
    for (const [p, c] of Object.entries(s.chips || {})) if (typeof c === 'number') { get(p).chips = c; get(p).chipIn = true; } // 未入力はnull
    const list = Object.values(t);
    for (const y of list) { y.yen = Math.round(y.pt * r.rate + y.chips * r.chip); y.avg = y.games ? (sum(y.ranks) + (y.rk || 0)) / y.games : 0; }
    list.sort((a, b) => b.pt - a.pt);
    return { rule: r, games, list, count: games.length + (s.hg || 0), chipSum: sum(list.map(y => y.chips)), chipAny: list.some(y => y.chipIn) };
  }

  // 誰が誰にいくら払うか
  function settle(list) {
    const plus = list.filter(x => x.yen > 0).map(x => ({ p: x.p, v: x.yen })).sort((a, b) => b.v - a.v);
    const minus = list.filter(x => x.yen < 0).map(x => ({ p: x.p, v: -x.yen })).sort((a, b) => b.v - a.v);
    const out = [];
    while (plus.length && minus.length) {
      const v = Math.min(plus[0].v, minus[0].v);
      out.push({ from: minus[0].p, to: plus[0].p, v });
      if (!(plus[0].v -= v)) plus.shift();
      if (!(minus[0].v -= v)) minus.shift();
    }
    return out;
  }

  // 全開催から選手ごとの成績。mode: 0=全部, 3, 4
  function stats(sessions, mode = 0) {
    const t = {}, get = p => t[p] ||= { p, log: [], path: [], cnt: 0, aggN: 0, aggRk: 0, aggPt: 0, aggExp: 0, dayPt: 0, pl: [0, 0, 0, 0], pt: 0, chips: 0, yen: 0, rating: 1500, vs: {}, c3: [0, 0, 0], c4: [0, 0, 0, 0], max: -Infinity };
    let k = 0;
    for (const s of [...sessions].sort((a, b) => a.createdAt - b.createdAt)) {
      const S = session(s);
      for (const g of S.games) {
        const { n, rows } = g.res;
        if (mode && n !== mode) continue;
        k++;
        const mean = avg(rows.map(x => get(x.p).rating));
        const delta = rows.map(x => {
          const y = get(x.p), f = Math.max(0.2, 1 - y.log.length * 0.002);
          return f * (30 - 60 * x.place / (n - 1) + (mean - y.rating) / 40);
        });
        rows.forEach((x, i) => {
          const y = get(x.p);
          y.rating += delta[i]; y.pt = r1(y.pt + x.pt);
          y.cnt++; y.path.push([k, y.pt, y.cnt]);
          y.log.push({ k, n, idx: x.idx, rank: x.rank, pt: x.pt, cum: y.pt, date: s.date });
          (n === 3 ? y.c3 : y.c4)[x.idx]++;
          y.max = Math.max(y.max, x.pt);
          if (mode) y.yen += x.pt * S.rule.rate;
          for (const o of rows) if (o !== x) {
            const v = y.vs[o.p] ||= { p: o.p, n: 0, win: 0, pt: 0 };
            v.n++; v.pt = r1(v.pt + x.pt); if (x.idx < o.idx) v.win++;
          }
        });
      }
      if (!mode && s.sum) {
        const seats = sum(Object.values(s.sum).map(v => v?.n || 0)); k += s.hg || 0;
        for (const [p, v] of Object.entries(s.sum)) if (v) {
          const y = get(p); y.pt = r1(y.pt + v.pt); y.cnt += v.n; y.path.push([k, y.pt, y.cnt]);
          if (v.n) { y.aggN += v.n; y.aggRk += v.rk; y.aggPt += v.pt; y.aggExp += v.n * s.hg / seats; } else y.dayPt += v.pt;
        }
        for (const [p, c] of Object.entries(s.pl || {})) if (c) { const y = get(p); y.pl = y.pl.map((x, i) => x + c[i]); }
      }
      if (!mode) for (const x of S.list) if (x.games || x.chips || x.pt) { const y = get(x.p); y.chips += x.chips; y.yen += x.yen; }
    }
    const list = Object.values(t).filter(y => y.path.length);
    for (const y of list) {
      const L = y.log, N = L.length + y.aggN, K = L.length + sum(y.pl), rate = c => K ? c / K : 0;
      Object.assign(y, {
        n: N, avgRank: N ? (sum(L.map(x => x.rank)) + y.aggRk) / N : null, avgPt: N ? (sum(L.map(x => x.pt)) + y.aggPt) / N : 0, yen: Math.round(y.yen),
        top: rate(L.filter(x => x.idx === 0).length + y.pl[0]), last: rate(L.filter(x => x.idx === x.n - 1).length + y.pl[3]),
        exp: N ? (sum(L.map(x => 1 / x.n)) + y.aggExp) / N : 0,
      });
      const m = avg(L.map(x => x.pt));
      y.sd = L.length < 5 ? 45 : Math.sqrt(avg(L.map(x => (x.pt - m) ** 2)));
      y.eval = N ? evaluate(y) : null;
    }
    return { list, count: k };
  }

  function evaluate(y) {
    const c = x => Math.max(0, Math.min(100, Math.round(x)));
    const parts = [
      ['着順', c(50 + (2.5 - y.avgRank) * 100), 0.35],
      ['トップ力', c(50 + (y.top - y.exp) * 250), 0.2],
      ['ラス回避', c(50 + (y.exp - y.last) * 250), 0.2],
      ['稼ぐ力', c(50 + y.avgPt * 3), 0.2],
      ['安定感', c(50 + (45 - y.sd) * 2.5), 0.05],
    ];
    const raw = sum(parts.map(p => p[1] * p[2]));
    const total = c(50 + (raw - 50) * y.n / (y.n + 10)); // 半荘が少ないうちは50に寄せる
    const grade = total >= 70 ? 'S' : total >= 60 ? 'A' : total >= 50 ? 'B' : total >= 40 ? 'C' : 'D';
    const hiTop = y.top >= y.exp, loLast = y.last <= y.exp;
    const type = hiTop && loLast ? '攻守そろった万能型' : hiTop ? 'トップかラスかの攻撃型' : loLast ? 'ラスを引かない守備型' : '立て直し中';
    const notes = [];
    const rec = y.log.slice(-10), ra = avg(rec.map(x => x.rank));
    if (y.log.length >= 15) notes.push(`直近10半荘の平均着順は${ra.toFixed(2)}。通算より${ra < y.avgRank - 0.1 ? '良く、上り調子' : ra > y.avgRank + 0.1 ? '悪く、下り調子' : '大きな変化なし'}。`);
    const w = [...parts].sort((a, b) => a[1] - b[1])[0];
    const tip = {
      '着順': '2着・3着を1つ上げる終盤の順位判断が課題。', 'トップ力': 'トップが少なめ。2着で終わった半荘に、逆転を狙えた局がなかったか見直したい。',
      'ラス回避': 'ラスが多め。持ち点が減った局の押し引きを見直したい。', '稼ぐ力': '着順のわりにptが伸びていない。打点か放銃点を見直したい。',
      '安定感': '浮き沈みが大きい。大きく負けた半荘の内容を振り返りたい。',
    };
    if (w[1] < 50) notes.push(tip[w[0]]);
    return { parts, total, grade, type, notes, few: y.n < 20 };
  }
  return { RULE, jantama, r1, sum, startOf, game, gamesOf, session, settle, stats };
})();
if (typeof module !== 'undefined') module.exports = Calc;
