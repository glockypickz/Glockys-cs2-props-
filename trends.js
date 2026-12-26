/** Trends: how often a player went over or under tonight's exact line in earlier matches (display only).
 *  Never changes a grade, pick, projection or record. Input series are newest first: [{date, opp, ev, kills, hs}].
 */
(function (root) {
  var MIN_RATE = 0.7;
  function count(rows, st, line) { var o = 0, u = 0, t = 0; rows.forEach(function (c) { if (c[st] > line) o++; else if (c[st] < line) u++; t += c[st]; }); return { n: rows.length, o: o, u: u, avg: rows.length ? t / rows.length : null }; }
  // o: {before, ev: 'lan'|'online'|null, same: function(opp) => is it tonight's opponent}
  function find(series, st, line, o) {
    o = o || {}; line = Number(line); if (!isFinite(line)) return [];
    var all = (series || []).filter(function (c) { return c[st] != null && (!o.before || c.date < o.before); }), sets = [], out = [];
    [20, 10].forEach(function (n) { if (all.length >= n) sets.push(['l' + n, all.slice(0, n), 'last ' + n + ' matches']); });
    if (o.ev) { var e = all.filter(function (c) { return c.ev === o.ev; }).slice(0, 20); if (e.length >= 10) sets.push(['ev', e, 'last ' + e.length + (o.ev === 'lan' ? ' LAN matches' : ' online matches')]); }
    if (o.same) { var h = all.filter(function (c) { return o.same(c.opp); }).slice(0, 10); if (h.length >= 4) sets.push(['h2h', h, 'last ' + h.length + ' matches against this team']); }
    sets.forEach(function (s) {
      var c = count(s[1], st, line), up = c.o >= c.u, k = up ? c.o : c.u; if (k / c.n < MIN_RATE) return;
      out.push({ key: s[0], pick: up ? 'OVER' : 'UNDER', hit: k, n: c.n, rate: k / c.n, avg: Math.round(c.avg * 10) / 10, label: s[2] });
    });
    return out.sort(function (a, b) { return score(b) - score(a); });
  }
  // 15 of 20 beats 7 of 10: a small sample is pulled toward a coin flip
  function score(t) { return (t.hit + 5) / (t.n + 10); }
  var api = { find: find, score: score, MIN_RATE: MIN_RATE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GPTrends = api;
})(typeof window !== 'undefined' ? window : this);
