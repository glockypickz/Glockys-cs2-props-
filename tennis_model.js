// Tennis projections: total games, games won, sets, tiebreaks, break points won, aces and double faults. Pure maths, no requests. Admin Tennis tab only, nothing to do with CS2.
// Each player's chance of winning a point on serve comes from the ratings (who is better) and both players' recent serve/return numbers (how serve-heavy the match is).
// Games, sets and the match follow from that. The chance is spread over better and worse days, because nobody plays to his average every time.
const LN10 = Math.log(10);
// Fitted on Oct 20 - Nov 19 2026 (1,976 matches), checked on Nov 20 - Dec 26 (1,252 matches it had not seen).
export const CFG = { c: .062, sd: .08, wT: .7, kT: 3, st: 0, rB: 60, kA: 100, oA: .4, rA: 4, kD: 200, rD: 6 };
// How much of the claimed confidence held up on unseen matches. Total games was a coin flip against real sportsbook lines (50% of 267), and aces barely beat one.
export const KEEP = { games_won: .9, break_points_won: .95, double_faults: .9, sets_played: .9, tiebreakers_played: .9, total_games: .25, aces: .3 }, WEAK = new Set(["total_games", "aces"]);
// average share of points won by the server, aces and double faults per serve point, by tour and surface
export const BASE = { ATP: { Hard: [.628, .078, .034], Clay: [.588, .04, .041], Grass: [.65, .1, .034] }, WTA: { Hard: [.557, .034, .048], Clay: [.529, .018, .052], Grass: [.58, .05, .048] } };
export const base = (tour, s) => { const t = BASE[tour] || BASE.ATP; return t[s] || t.Hard; };
export function hold(p) { const q = 1 - p, d = p * p / (p * p + q * q); return p ** 4 * (1 + 4 * q + 10 * q * q) + 20 * p ** 3 * q ** 3 * d; }
export function tiebreak(a, b) { // a, b: chance each wins a point on his own serve; A serves first
  const m = {}, f = (x, y) => { if (x >= 7 && x - y >= 2) return 1; if (y >= 7 && y - x >= 2) return 0; if (x === 6 && y === 6) { const w = a * (1 - b), l = (1 - a) * b; return w / (w + l); }
    const k = x * 9 + y; if (k in m) return m[k]; const n = x + y, A = ((n + 1) >> 1) % 2 === 0, p = A ? a : 1 - b; return (m[k] = p * f(x + 1, y) + (1 - p) * f(x, y + 1)); };
  return f(0, 0);
}
function setDist(a, b) { // [[games A, games B, tiebreak, chance]], averaged over who serves first
  const ha = hold(a), hb = hold(b), t = tiebreak(a, b), out = {};
  for (const first of [0, 1]) {
    let S = { "0,0": .5 };
    for (let g = 0; g < 12; g++) { const N = {}; for (const k in S) { const [x, y] = k.split(",").map(Number), p = (g + first) % 2 === 0 ? ha : 1 - hb;
      for (const [u, v, q] of [[x + 1, y, p], [x, y + 1, 1 - p]]) { const z = S[k] * q, key = u + "," + v; if ((u >= 6 || v >= 6) && Math.abs(u - v) >= 2) out[key] = (out[key] || 0) + z; else N[key] = (N[key] || 0) + z; } } S = N; }
    const z = S["6,6"] || 0; out["7,6"] = (out["7,6"] || 0) + z * t; out["6,7"] = (out["6,7"] || 0) + z * (1 - t);
  }
  return Object.entries(out).map(([k, p]) => { const [x, y] = k.split(",").map(Number); return [x, y, x + y === 13 ? 1 : 0, p]; });
}
const memo = new Map();
export function matchDist(a, b, bo) { // marginal chances for one pair of serve strengths
  const key = a.toFixed(2) + b.toFixed(2) + bo; if (memo.has(key)) return memo.get(key);
  const S = setDist(+a.toFixed(2), +b.toFixed(2)), need = bo === 5 ? 3 : 2, W = 36, r = { tot: Array(66).fill(0), ga: Array(W).fill(0), gb: Array(W).fill(0), sets: Array(6).fill(0), tb: Array(6).fill(0), win: 0 };
  let L = new Map([[0, 1]]); // state: sets A, sets B, games A, games B, tiebreaks
  const enc = (x, y, g, h, t) => (((x * 4 + y) * W + g) * W + h) * 6 + t;
  for (let n = 1; n <= bo && L.size; n++) { const N = new Map(); for (const [k, p] of L) { const t = k % 6, h = Math.floor(k / 6) % W, g = Math.floor(k / 6 / W) % W, xy = Math.floor(k / 6 / W / W), x = xy >> 2, y = xy & 3;
    for (const [u, v, w, q] of S) { const z = p * q; if (z < 1e-7) continue; const A = u > v, x2 = x + (A ? 1 : 0), y2 = y + (A ? 0 : 1), g2 = g + u, h2 = h + v, t2 = t + w;
      if (x2 === need || y2 === need) { r.tot[g2 + h2] += z; r.ga[g2] += z; r.gb[h2] += z; r.sets[n] += z; r.tb[t2] += z; if (A) r.win += z; } else { const e = enc(x2, y2, g2, h2, t2); N.set(e, (N.get(e) || 0) + z); } } } L = N; }
  if (memo.size > 6000) memo.clear(); memo.set(key, r); return r;
}
const N5 = [[-2.857, .01126], [-1.356, .22208], [0, .53333], [1.356, .22208], [2.857, .01126]], N3 = [[0, 1]]; // spreading the total as well did not help
export const mean = (d) => d.reduce((s, p, i) => s + p * i, 0) / (d.reduce((s, p) => s + p, 0) || 1);
// recent matches of one player -> shrunken averages. h: [{tour, surface, sp, spw, osp, ospw, ace, df, oace}]
export function profile(h, cfg = CFG) {
  let dev = 0, n = 0, ace = 0, ea = 0, df = 0, ed = 0, oa = 0, eo = 0;
  for (const m of h) { const B = base(m.tour, m.surface); if (!(m.sp > 20 && m.osp > 20)) continue; n++; dev += m.spw / m.sp + m.ospw / m.osp - 2 * B[0]; 
    if (m.ace != null) { ace += m.ace; ea += m.sp * B[1]; } if (m.df != null) { df += m.df; ed += m.sp * B[2]; } if (m.oace != null) { oa += m.oace; eo += m.osp * B[1]; } } // a blank count is unknown, not zero
  const kA = cfg.kA * .06, kD = cfg.kD * .045; return { n, style: dev / (n + cfg.kT), ace: (ace + kA) / (ea + kA), df: (df + kD) / (ed + kD), ret: (oa + 2 * kA) / (eo + 2 * kA) };
}
const nb = (m, r) => { const out = [], q = r / (r + m); let p = q ** r; for (let i = 0; i < 60; i++) { out.push(p); p *= (i + r) / (i + 1) * (1 - q); } return out; };
// z: strength difference in log-odds (A minus B). Returns the chances for every stat, for both players.
export function project({ tour, surface, bo = 3, z, a, b }, cfg = CFG) {
  const B = base(tour, surface), D = cfg.c * z, T = 2 * B[0] + cfg.wT * (a.style + b.style), r = { tot: Array(66).fill(0), ga: Array(36).fill(0), gb: Array(36).fill(0), sets: Array(6).fill(0), tb: Array(6).fill(0), win: 0 }; let ba = 0, bb = 0;
  const cl = (x) => Math.min(.85, Math.max(.35, x));
  for (const [x, w] of N5) for (const [y, v] of N3) { const d = D + x * cfg.sd, t = T + y * cfg.st, pa = cl((t + d) / 2), pb = cl((t - d) / 2), m = matchDist(pa, pb, bo), q = w * v;
    for (const k of ["tot", "ga", "gb", "sets", "tb"]) for (let i = 0; i < r[k].length; i++) r[k][i] += q * m[k][i]; r.win += q * m.win;
    const sg = (mean(m.tot) - mean(m.tb)) / 2; ba += q * sg * (1 - hold(pb)); bb += q * sg * (1 - hold(pa)); }
  const pts = (mean(r.tot) - mean(r.tb)) / 2 * 6.35 + 6 * mean(r.tb), S = (me, op, brk, g) => ({ games_won: g, break_points_won: nb(brk, cfg.rB), aces: nb(pts * B[1] * me.ace * op.ret ** cfg.oA, cfg.rA), double_faults: nb(pts * B[2] * me.df, cfg.rD) });
  return { win: r.win, total_games: r.tot, sets_played: r.sets, tiebreakers_played: r.tb, a: S(a, b, ba, r.ga), b: S(b, a, bb, r.gb) };
}
// chance to finish over a line; a tie on a whole number is left out of both sides
export function over(d, line) { let o = 0, u = 0; d.forEach((p, i) => { if (i > line) o += p; else if (i < line) u += p; }); return o + u ? o / (o + u) : .5; }
// One prop: Over or Under, the chance after KEEP, and the projection
export function call(p, side, stat, line) {
  const d = stat in p ? p[stat] : p[side] && p[side][stat]; if (!Array.isArray(d)) return null;
  const o = .5 + KEEP[stat] * (over(d, line) - .5), up = o >= .5, c = up ? o : 1 - o;
  return { pick: up ? "O" : "U", p: +c.toFixed(3), m: +mean(d).toFixed(1), toss: WEAK.has(stat) || c < .55 };
}
