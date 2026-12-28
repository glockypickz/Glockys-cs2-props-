// Ask Glocky: parse a question and compute answers from our data only (players.json + team_strength.json + live board lines + games). Numbers never come from the language model.
// GPModel (model.js, same v1e code the site uses) must be loaded onto globalThis.GPModel first.

const MAPS = ["ancient", "anubis", "inferno", "mirage", "nuke", "dust2", "vertigo", "overpass", "train", "cache", "italy", "office", "cobblestone"];
const MAP_RE = new RegExp("\\b(dust\\s*2|cobblestone|" + MAPS.filter((m) => m !== "dust2").join("|") + ")\\b", "i");
const STOP = new Set(["the", "a", "an", "on", "of", "for", "vs", "versus", "and", "or", "to", "in", "is", "it", "his", "her", "their", "what", "whats", "what's", "how", "does", "do", "did", "please", "tell", "me", "about", "with", "from", "this", "that", "over", "under", "line", "prop", "maps", "map", "lan", "online", "kills", "kill", "headshots", "headshot", "hs", "percentage", "percent", "avg", "average", "last", "season", "team", "player", "chance", "win", "odds", "rank", "vrs", "world", "grade", "grader", "glocky", "should", "i", "take", "pick"]);

function M() {
  const m = globalThis.GPModel;
  if (!m) throw new Error("GPModel is not loaded");
  return m;
}

// "FL1T x LUKOIL" also indexes as "fl1t", so a question like "fl1ts" can still match.
function playerNameKeys(name) {
  const GM = M();
  const keys = [];
  const seen = new Set();
  function add(s) {
    const k = GM.norm(s);
    if (k && k.length >= 3 && !seen.has(k)) { seen.add(k); keys.push(k); }
  }
  add(name);
  const core = String(name || "").split(/\s+[x×]\s+/i)[0].trim();
  if (core && core !== String(name || "").trim()) add(core);
  // "Gafolo *Certto Telecom": a sponsor after " *" is not part of the name. ("NLG* s1n" has no space before the star, so it is left alone.)
  const nosp = String(name || "").split(/\s+\*/)[0].trim();
  if (nosp && nosp !== String(name || "").trim()) add(nosp);
  return keys;
}

function playerWeight(p) {
  return (p.logs || p.rows || (p._src && p._src.rows) || []).length;
}

// Decode one compact (fmt 2) player. Does not attach the result to the shared store.
function decodeStub(store, stub) {
  if (!stub) return null;
  if (stub.logs) return stub;
  if (!store || !store._compact || !stub._src) return stub;
  const one = M().decodePlayers({
    fmt: 2,
    s: store._compact.s,
    cols: store._compact.cols,
    xcols: store._compact.xcols,
    players: [stub._src]
  });
  return (one && one.players && one.players[0]) || stub;
}

export function hydratePlayer(store, p) {
  if (!p) return null;
  if (p.logs) return p;
  if (p._decoded && p._decoded.logs) return p._decoded;
  const d = decodeStub(store, p);
  if (d && d.logs && p !== d) p._decoded = d;
  return d;
}

function boardTeamsByName(store) {
  if (store && store._boardTeams) return store._boardTeams;
  const map = new Map();
  for (const l of (store && store.lines) || []) {
    if (!l || !l.team || !l.player) continue;
    const at = String(l.starts_at || l.start || "");
    for (const k of playerNameKeys(l.player)) {
      const cur = map.get(k);
      if (!cur || at > cur.at) map.set(k, { team: l.team, at });
    }
  }
  if (store) store._boardTeams = map;
  return map;
}

function boardTeamFor(store, name) {
  const map = boardTeamsByName(store);
  for (const k of playerNameKeys(name)) {
    const hit = map.get(k);
    if (hit && hit.team) return hit.team;
  }
  return "";
}

function teamFromGames(store, player) {
  const GM = M();
  const hyd = hydratePlayer(store, player) || player;
  const logs = (hyd.logs || []).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (!logs.length) return "";
  const latest = logs[0];
  const opp = latest.opp || "";
  const mid = latest.mid;
  const day = String(latest.date || "").slice(0, 10);
  for (const g of (store && store.games) || []) {
    const idOk = mid != null && g.id != null && String(g.id) === String(mid);
    const dayOk = day && String(g.start || "").slice(0, 10) === day &&
      ((opp && (GM.teq(g.team1, opp) || GM.teq(g.team2, opp))) || !opp);
    if (!idOk && !dayOk) continue;
    if (opp && GM.teq(g.team1, opp) && g.team2) return g.team2;
    if (opp && GM.teq(g.team2, opp) && g.team1) return g.team1;
  }
  return "";
}

function teamFromTeammates(store, mid, opp, day) {
  if (mid == null && !(day && opp)) return "";
  const GM = M();
  const compact = store && store._compact;
  const S = (compact && compact.s) || [];
  const cols = (compact && compact.cols) || [];
  const iMid = cols.indexOf("mid");
  const iOpp = cols.indexOf("opp");
  const iDate = cols.indexOf("date");
  const counts = new Map();
  for (const stub of (store && store.players) || []) {
    if (!stub.team || (opp && GM.teq(stub.team, opp))) continue;
    let hit = false;
    const rows = stub._src && stub._src.rows;
    if (rows && compact) {
      for (const r of rows) {
        const rMid = iMid >= 0 ? r[iMid] : null;
        const rOpp = iOpp >= 0 && r[iOpp] != null ? S[r[iOpp]] : "";
        const rDate = iDate >= 0 && r[iDate] != null ? String(S[r[iDate]] || "").slice(0, 10) : "";
        if (mid != null && rMid != null && String(rMid) === String(mid) && (!opp || GM.teq(rOpp, opp))) { hit = true; break; }
        if ((mid == null || rMid == null) && day && rDate === day && opp && GM.teq(rOpp, opp)) { hit = true; break; }
      }
    } else {
      for (const l of stub.logs || []) {
        if (mid != null && l.mid != null && String(l.mid) === String(mid) && (!opp || GM.teq(l.opp, opp))) { hit = true; break; }
        if ((mid == null || l.mid == null) && day && String(l.date || "").slice(0, 10) === day && opp && GM.teq(l.opp, opp)) { hit = true; break; }
      }
    }
    if (!hit) continue;
    const k = GM.tn(stub.team);
    if (!k) continue;
    const rec = counts.get(k) || { n: 0, label: stub.team };
    rec.n++;
    counts.set(k, rec);
  }
  let best = null;
  for (const rec of counts.values()) {
    if (!best || rec.n > best.n) best = rec;
  }
  return (best && best.n >= 2) ? best.label : "";
}

// The stored player.team field can lag a roster move. Prefer the live board,
// then the other side of the player's most recent logged match in games.json,
// then a majority vote of teammates in that same match, then the field.
export function currentTeam(store, player) {
  if (!player) return "";
  if (player._currentTeam) return player._currentTeam;
  const fromBoard = boardTeamFor(store, player.name);
  if (fromBoard) { player._currentTeam = fromBoard; return fromBoard; }
  const fromGames = teamFromGames(store, player);
  if (fromGames) { player._currentTeam = fromGames; return fromGames; }
  const hyd = hydratePlayer(store, player) || player;
  const logs = (hyd.logs || []).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  if (logs.length) {
    const latest = logs[0];
    const fromMates = teamFromTeammates(store, latest.mid, latest.opp, String(latest.date || "").slice(0, 10));
    if (fromMates) { player._currentTeam = fromMates; return fromMates; }
  }
  const fallback = player.team || (hyd && hyd.team) || "";
  player._currentTeam = fallback;
  return fallback;
}

export function playerOnTeam(store, player, team, cheap) {
  if (!team) return true;
  if (!player) return false;
  const GM = M();
  if (player.team && (GM.teq(player.team, team) || GM.tn(player.team).includes(GM.tn(team)) || GM.tn(team).includes(GM.tn(player.team)))) return true;
  const hint = boardTeamFor(store, player.name);
  if (hint && (GM.teq(hint, team) || GM.tn(hint).includes(GM.tn(team)) || GM.tn(team).includes(GM.tn(hint)))) return true;
  if (cheap) return false;
  const cur = currentTeam(store, player);
  return !!(cur && (GM.teq(cur, team) || GM.tn(cur).includes(GM.tn(team)) || GM.tn(team).includes(GM.tn(cur))));
}

// Elo / team context from compact rows, one player at a time, so the Worker stays under 128 MB.
// Same math as GPModel.build, but it does not keep every player's decoded logs or series cache.
function buildCtx(store) {
  const GM = M();
  if (!store._compact) return GM.build(store.players, null, store.strength, store.ranks);
  const P = {};
  const srcP = GM.PARAMS || {};
  for (const k in srcP) P[k] = srcP[k];
  const ctx = {
    P, players: store.players, ranks: store.ranks || {},
    ser: new Map(), ser1: new Map(), eloHist: {}, teamCum: {}, teamMids: {},
    S: GM.prepStrength(store.strength)
  };
  const S = store._compact.s || [];
  const cols = store._compact.cols || [];
  const idx = {};
  for (let i = 0; i < cols.length; i++) idx[cols[i]] = i;
  const maps = [];
  const seen = {};
  const teamRows = {};
  const tmp = { P, ser: new Map(), ser1: new Map() };
  const allMaps = {}, teamUniq = {}, teamEv = {}, pace = {};
  for (const stub of store.players) {
    const t = GM.tn(stub.team);
    const rows = (stub._src && stub._src.rows) || [];
    for (const r of rows) {
      const rd = idx.rd != null ? r[idx.rd] : null;
      const rw = idx.rw != null ? r[idx.rw] : null;
      const mid = idx.mid != null ? r[idx.mid] : null;
      const n = idx.n != null ? r[idx.n] : null;
      const date = idx.date != null && r[idx.date] != null ? S[r[idx.date]] : "";
      const opp = idx.opp != null && r[idx.opp] != null ? S[r[idx.opp]] : "";
      const key = String(mid) + "|" + String(n);
      if (typeof rd === "number" && typeof rw === "number" && rd >= 13 && rw * 2 !== rd && !seen[key]) {
        seen[key] = 1;
        maps.push([date || "", Number(mid) || 0, Number(n) || 0, t, GM.tn(opp), rw * 2 > rd ? 1 : 0]);
      }
    }
    const hyd = decodeStub(store, stub);
    if (hyd && hyd.logs) {
      GM.paceAdd(pace, hyd);
      // Same scout-map data GPModel.build makes (one row per (mid, n), rounds >= 13): used by the per-map term and match-type lookup.
      hyd.logs.forEach(function (l) {
        if ((l.ev === "lan" || l.ev === "online") && l.date) {
          const m = teamEv[t] = teamEv[t] || {};
          m[l.date] = (m[l.date] === "lan" || l.ev === "lan") ? "lan" : "online";
        }
      });
      const pos = {};
      hyd.logs.forEach(function (l) { if ((l.mid || 0) > 0) pos[String(l.date) + "|" + l.n + "|" + GM.tn(l.opp)] = 1; });
      hyd.logs.forEach(function (l) {
        const mid = l.mid;
        if (mid == null || l.n == null || !l.date) return;
        if (mid < 0 && pos[String(l.date) + "|" + l.n + "|" + GM.tn(l.opp)]) return;
        if (!(t && typeof l.rd === "number" && l.rd >= 13)) return;
        const key = String(mid) + "|" + l.n;
        if (!allMaps[key]) allMaps[key] = [l.date, l.map];
        if (!teamUniq[t]) teamUniq[t] = {};
        if (!teamUniq[t][key]) teamUniq[t][key] = { date: l.date, map: l.map };
      });
      GM.series(tmp, hyd).forEach(function (c) {
        (ctx.teamMids[t] = ctx.teamMids[t] || []).push([c.date, c.mid]);
        if (c.rd) (teamRows[t] = teamRows[t] || []).push([c.date, c.kills, c.hs != null ? c.hs : 0, c.rd]);
      });
      tmp.ser.clear();
      tmp.ser1.clear();
    }
  }
  ctx.paceIdx = GM.paceIndex(pace);   // high-kill matchup boost: the stubs in store.players have no logs to work it out from
  Object.keys(ctx.teamMids).forEach(function (t) {
    ctx.teamMids[t].sort(function (a, b) {
      if (a[0] !== b[0]) return a[0] < b[0] ? 1 : -1;
      return a[1] === b[1] ? 0 : (a[1] < b[1] ? 1 : -1);
    });
  });
  maps.sort(function (a, b) {
    if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
    if (a[1] !== b[1]) return a[1] - b[1];
    return a[2] - b[2];
  });
  const R = {}, K = P.elo_k;
  function winp(ra, rb) { return 1 / (1 + Math.pow(10, (rb - ra) / 400)); }
  maps.forEach(function (m) {
    const a = m[3], b = m[4];
    const ra = Object.prototype.hasOwnProperty.call(R, a) ? R[a] : 1500;
    const rb = Object.prototype.hasOwnProperty.call(R, b) ? R[b] : 1500;
    const e = winp(ra, rb);
    R[a] = ra + K * (m[5] - e);
    R[b] = rb - K * (m[5] - e);
    [[a, R[a]], [b, R[b]]].forEach(function (x) {
      const h = ctx.eloHist[x[0]] = ctx.eloHist[x[0]] || [[], []];
      h[0].push(m[0]);
      h[1].push(x[1]);
    });
  });
  Object.keys(teamRows).forEach(function (t) {
    const rows = teamRows[t].sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
    const ds = [], ck = [0], ch = [0], cr = [0];
    rows.forEach(function (r) {
      ds.push(r[0]); ck.push(ck[ck.length - 1] + r[1]); ch.push(ch[ch.length - 1] + r[2]); cr.push(cr[cr.length - 1] + r[3]);
    });
    ctx.teamCum[t] = [ds, ck, ch, cr];
  });
  const gmaps = Object.keys(allMaps).map(function (k) { return allMaps[k]; });
  gmaps.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });
  const teamMaps = {};
  Object.keys(teamUniq).forEach(function (t) {
    teamMaps[t] = Object.keys(teamUniq[t]).map(function (k) { return teamUniq[t][k]; });
    teamMaps[t].sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  });
  ctx.gmaps = gmaps; ctx.gdates = gmaps.map(function (x) { return x[0]; });
  ctx.teamEv = teamEv;
  ctx.teamMaps = teamMaps; ctx.matchMaps = (ctx.S && ctx.S.match_maps) || [];
  return ctx;
}

export function ensureCtx(store) {
  if (!store) throw new Error("store is missing");
  return store.ctx;
}

function normMap(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/dust2/g, "dust2");
}

function periodOf(text) {
  const s = String(text || "").toLowerCase().replace(/[\s_\-]/g, "");
  if (s.includes("maps12") || s.includes("maps1and2") || s.includes("map1and2") || s.includes("mapsonetwo")) return "Maps 1-2";
  if (s === "map1" || (s.includes("map1") && !s.includes("maps12"))) return "Map 1";
  return null;
}

function parseLine(q) {
  const s = String(q || "");
  const near = s.match(/\b(?:over|under|o\/u|line)\s+(\d{1,3}(?:\.\d{1,2})?)\b/i);
  if (near) return parseFloat(near[1]);
  const dec = s.match(/\b(\d{1,3}\.\d{1,2})\b/);
  if (dec) return parseFloat(dec[1]);
  return null;
}

function parseWindow(q) {
  const s = String(q || "").toLowerCase();
  const m = s.match(/\blast\s*(\d{1,2})\b/);
  if (m) {
    const n = +m[1];
    if (n === 5 || n === 10 || n === 15 || n === 20) return n;
  }
  if (/\b(season|this year|szn|all logged|overall|career in our data)\b/.test(s)) return "szn";
  return null;
}

function parseEv(q) {
  const s = String(q || "").toLowerCase();
  if (/\blan\b/.test(s)) return "lan";
  if (/\bonline\b/.test(s)) return "online";
  return null;
}

function parseStat(q) {
  const s = String(q || "").toLowerCase();
  if (/\b(headshot\s*%|hs\s*%|hs%|headshot\s*percentage|headshot\s*percent|hs\s*percent|hs\s*rate)\b/.test(s)) return "hsp";
  if (/\b(headshots?|hs)\b/.test(s)) return "hs";
  if (/\b(k\/?d|kill\/death)\b/.test(s)) return "kd";
  if (/\badr\b/.test(s)) return "adr";
  if (/\b(kills?\/map|kpr|kills per map)\b/.test(s)) return "kpm";
  if (/\bkills?\b/.test(s)) return "kills";
  if (/\b(vrs|world rank|ranking|rank)\b/.test(s)) return "rank";
  if (/\b(win chance|win probability|odds|moneyline|implied)\b/.test(s)) return "odds";
  if (/\b(pick\s*%|pick rate|veto|ban tendency|map pool|map stats|map chance)/.test(s)) return "maps";
  return null;
}

function isGradeQuestion(q, line) {
  const s = String(q || "").toLowerCase();
  if (/\b(over|under|o\/u|grade this|should i (take|bet|fade)|what do you think of (the )?line)\b/.test(s)) return true;
  if (line != null && /\b(kills?|headshots?|hs|prop|line)\b/.test(s)) return true;
  return false;
}

// "Name on the lines": "name in the stats". Same table as ALIASES in app.js and grader.py (tests/test_ask_aliases.mjs
// keeps the three equal). Matched on the letters and digits only, so "Koala" and "koala " work too.
export const ALIASES = { "4Z": "EP.-4Z", "Ag1l": "agl", "koala": "koaLx", "EmiliaQAQ": "Emilia-3-", "abizz": "abz", "npl": "nipl", "Jee": "NHJee-", "tex1y": "SUN.tex1y", "tutu": "NH_tutu0817" };

function aliasFor(name) {
  const GM = M();
  const k = GM.norm(name);
  for (const a of Object.keys(ALIASES)) if (GM.norm(a) === k) return ALIASES[a];
  return null;
}

export function findPlayer(store, name, team) {
  const GM = M();
  const k = GM.norm(name);
  if (!k) return null;
  const ix = store.index;
  let pool = ix.exact.get(k) || [];
  if (team) pool = pool.filter((p) => playerOnTeam(store, p, team));
  if (pool.length === 1) return hydratePlayer(store, pool[0]);
  if (pool.length > 1) return hydratePlayer(store, pickBest(pool));
  const al = aliasFor(name);
  if (al) {
    let ap = ix.exact.get(GM.norm(al)) || [];
    if (team) ap = ap.filter((p) => playerOnTeam(store, p, team));
    if (ap.length) return hydratePlayer(store, pickBest(ap));
  }
  if (k.length < 3) return null;
  const loose = [];
  for (const [nk, arr] of ix.exact) {
    if (nk.includes(k) || k.includes(nk)) {
      for (const p of arr) {
        if (!team || playerOnTeam(store, p, team)) loose.push(p);
      }
    }
  }
  const uniq = uniquePlayers(loose);
  if (uniq.length === 1) return hydratePlayer(store, uniq[0]);
  return null;
}

function uniquePlayers(arr) {
  const seen = new Set(), out = [];
  for (const p of arr) {
    const id = M().norm(p.name) + "|" + M().tn(p.team);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(p);
  }
  return out;
}

function pickBest(arr) {
  return arr.slice().sort((a, b) => playerWeight(b) - playerWeight(a))[0] || null;
}

export function findTeam(store, name) {
  const GM = M();
  const k = GM.tn(name);
  if (!k) return null;
  if (store.teams.has(k)) return store.teams.get(k);
  for (const [tk, label] of store.teams) {
    if (tk.includes(k) || k.includes(tk)) return label;
  }
  return null;
}

function playersInQuestion(store, q) {
  const GM = M();
  const raw = String(q || "");
  const qn = GM.norm(raw);
  const hits = [];
  for (const [nk, arr] of store.index.exact) {
    if (nk.length < 3) continue;
    if (qn.includes(nk)) hits.push({ nk, arr, n: nk.length });
  }
  // A name that only exists as an alias ("koala" for "koaLx") is not an index key, so look for it here too.
  for (const from of Object.keys(ALIASES)) {
    const ak = GM.norm(from);
    if (ak.length < 3 || !qn.includes(ak) || hits.some((h) => h.nk === ak)) continue;
    const arr = store.index.exact.get(GM.norm(ALIASES[from]));
    if (arr && arr.length) hits.push({ nk: ak, arr, n: ak.length });
  }
  hits.sort((a, b) => b.n - a.n);
  const picked = [];
  const used = new Set();
  for (const h of hits) {
    if (used.has(h.nk)) continue;
    // skip if this name is a subset of a longer already-picked name
    if (picked.some((p) => p.nk.includes(h.nk) && p.nk !== h.nk)) continue;
    const p = hydratePlayer(store, pickBest(h.arr));
    if (p) {
      picked.push({ nk: h.nk, player: p });
      used.add(h.nk);
    }
    if (picked.length >= 3) break;
  }
  return picked.map((x) => x.player);
}

function teamsInQuestion(store, q) {
  const GM = M();
  const qn = GM.norm(q);
  const hits = [];
  for (const [tk, label] of store.teams) {
    if (tk.length < 3) continue;
    if (qn.includes(tk)) hits.push({ tk, label, n: tk.length });
  }
  hits.sort((a, b) => b.n - a.n);
  const out = [];
  const seen = new Set();
  for (const h of hits) {
    if (seen.has(h.label)) continue;
    if (out.some((t) => GM.tn(t).includes(h.tk))) continue;
    out.push(h.label);
    seen.add(h.label);
    if (out.length >= 2) break;
  }
  return out;
}

function parseMap(q) {
  const m = String(q || "").match(MAP_RE);
  if (!m) return null;
  let name = m[1].trim();
  if (/^dust\s*2$/i.test(name)) name = "Dust2";
  return name.replace(/^\w/, (c) => c.toUpperCase()).replace(/dust2/i, "Dust2");
}

export function parseQuestion(q, store) {
  const text = String(q || "").trim();
  const line = parseLine(text);
  const period = periodOf(text) || (isGradeQuestion(text, line) ? "Maps 1-2" : null);
  const ev = parseEv(text);
  const window = parseWindow(text);
  const map = parseMap(text);
  let stat = parseStat(text);
  const players = playersInQuestion(store, text);
  const teams = teamsInQuestion(store, text);
  const player = players[0] || null;
  // opponent: a team that isn't the player's team, or the second team mentioned
  let opp = null;
  if (player) {
    const cur = currentTeam(store, player) || player.team;
    opp = teams.find((t) => !M().teq(t, cur)) || null;
  } else if (teams.length >= 2) {
    opp = teams[1];
  }
  const team = player ? (currentTeam(store, player) || player.team) : (teams[0] || null);
  const grade = isGradeQuestion(text, line) && (player || /[+]/.test(text));
  if (grade && !stat) stat = "kills";
  if (stat === "hs" && grade) stat = "hs";
  let intent = "unknown";
  if (grade && player) intent = "grade";
  else if (stat === "rank" || (/\b(vrs|world rank)\b/i.test(text) && team)) intent = "rank";
  else if (stat === "odds" || (/\b(win chance|odds|map chance)/i.test(text) && team)) intent = "odds";
  else if (stat === "maps" && team) intent = "maps";
  else if (player && (stat || ev || map || window)) intent = "player_stat";
  else if (player) intent = "player_stat";
  else if (team) intent = "team";
  else if (/\b(how do you grade|grader|projection|letter grade|what does a\+|what is a grade)\b/i.test(text)) intent = "method";
  return {
    text, intent, player, players, team, teams, opp, stat, line, period, ev, map, window
  };
}

// Merge a model-parsed JSON object, but only keep values that resolve against our data.
// Numbers already parsed deterministically (line) win if both exist and differ? Deterministic line wins
// if present; otherwise accept a numeric Gemini line.
export function mergeParsedIntent(det, raw, store) {
  if (!raw || typeof raw !== "object") return det;
  const out = Object.assign({}, det);
  if (raw.player && !out.player) {
    const p = findPlayer(store, raw.player, raw.team || "");
    if (p) {
      out.player = p;
      out.team = p.team;
      if (out.intent === "unknown") out.intent = out.line != null ? "grade" : "player_stat";
    }
  }
  if (raw.team && !out.team) {
    const t = findTeam(store, raw.team);
    if (t) out.team = t;
  }
  if (raw.opponent && !out.opp) {
    const t = findTeam(store, raw.opponent);
    if (t) out.opp = t;
  }
  if (raw.stat && !out.stat) {
    const st = parseStat(String(raw.stat));
    if (st) out.stat = st;
  }
  if (out.line == null && raw.line != null && isFinite(+raw.line)) out.line = +raw.line;
  if (!out.period && raw.period) {
    const per = periodOf(String(raw.period)) || (String(raw.period).toLowerCase().includes("map 1") && !String(raw.period).toLowerCase().includes("1-2") ? "Map 1" : null);
    if (per) out.period = per;
  }
  if (!out.ev && (raw.ev === "lan" || raw.ev === "online")) out.ev = raw.ev;
  if (!out.map && raw.map) {
    const mp = parseMap(String(raw.map)) || (MAPS.includes(normMap(raw.map)) ? raw.map : null);
    if (mp) out.map = mp;
  }
  if (!out.window && raw.window) {
    const w = parseWindow("last " + raw.window) || (raw.window === "szn" || raw.window === "season" ? "szn" : null);
    if (w) out.window = w;
  }
  if (out.player && out.line != null && out.intent !== "grade" && isGradeQuestion(out.text + " over " + out.line + " kills", out.line)) {
    out.intent = "grade";
    if (!out.stat) out.stat = "kills";
    if (!out.period) out.period = "Maps 1-2";
  }
  if (raw.intent === "grade" && out.player) {
    out.intent = "grade";
    if (!out.stat) out.stat = "kills";
    if (!out.period) out.period = "Maps 1-2";
  }
  return out;
}

function sortLogs(logs) {
  return logs.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.mid !== b.mid) return String(a.mid) < String(b.mid) ? 1 : -1;
    return (b.n || 0) - (a.n || 0);
  });
}

function filterLogs(p, intent, seasonStart) {
  let logs = sortLogs((p && p.logs) || []);
  if (intent.ev === "lan" || intent.ev === "online") logs = logs.filter((l) => l.ev === intent.ev);
  if (intent.map) logs = logs.filter((l) => normMap(l.map) === normMap(intent.map));
  if (intent.period === "Map 1") logs = logs.filter((l) => l.n === 1);
  if (intent.window === "szn" && seasonStart) logs = logs.filter((l) => (l.date || "") >= seasonStart);
  else if (typeof intent.window === "number") logs = logs.slice(0, intent.window);
  return logs;
}

function sum(rows, key) {
  let s = 0;
  for (const r of rows) s += Number(r[key]) || 0;
  return s;
}

function hsPct(logs) {
  const rows = logs.filter((l) => l.hs != null && l.kills != null);
  const kills = sum(rows, "kills");
  const hs = sum(rows, "hs");
  return { maps: rows.length, kills, hs, hsp: kills ? +(100 * hs / kills).toFixed(2) : null };
}

function kdOf(logs) {
  const rows = logs.filter((l) => l.kills != null && l.d != null);
  const k = sum(rows, "kills"), d = sum(rows, "d");
  return { maps: rows.length, kills: k, deaths: d, kd: d ? +(k / d).toFixed(2) : (k ? k : null) };
}

function adrOf(logs) {
  const rows = logs.filter((l) => l.adr != null);
  if (!rows.length) return { maps: 0, adr: null };
  return { maps: rows.length, adr: +(sum(rows, "adr") / rows.length).toFixed(1) };
}

function avgStat(logs, key) {
  const rows = logs.filter((l) => l[key] != null);
  if (!rows.length) return { maps: 0, avg: null };
  return { maps: rows.length, avg: +(sum(rows, key) / rows.length).toFixed(2) };
}

function seriesOf(store, p, period) {
  return M().series(ensureCtx(store), p, period || "Maps 1-2");
}

function latestRanking(strength, kind) {
  const snaps = ((strength || {}).rankings || {})[kind] || [];
  if (!snaps.length) return null;
  const last = snaps[snaps.length - 1];
  const items = Object.entries(last.points || {}).sort((a, b) => b[1] - a[1]);
  return { date: last.date, items };
}

export function teamRank(store, team, kind) {
  const r = latestRanking(store.strength, kind);
  if (!r || !team) return null;
  const key = M().tn(team);
  const i = r.items.findIndex(([t]) => M().tn(t) === key);
  if (i < 0) return null;
  return { kind, team, rank: i + 1, points: r.items[i][1], of: r.items.length, date: r.date };
}

export function teamMapStats(store, team) {
  const maps = (store.strength || {}).maps || {};
  const key = Object.keys(maps).find((k) => M().teq(k, team));
  if (!key) return null;
  const arr = maps[key] || [];
  const snap = arr[arr.length - 1];
  if (!snap) return null;
  const rows = Object.entries(snap.maps || {}).map(([m, v]) => ({
    map: m, played: v[0], rounds: v[1], pickPct: v[2]
  })).sort((a, b) => (b.pickPct || 0) - (a.pickPct || 0));
  return { team, asof: snap.asof, maps: rows };
}

export function matchOdds(store, team, opp) {
  const rows = (store.strength || {}).odds || [];
  if (!team) return null;
  const hits = [];
  for (const o of rows) {
    const left = M().teq(o.n1, team) && (!opp || M().teq(o.n2, opp));
    const right = M().teq(o.n2, team) && (!opp || M().teq(o.n1, opp));
    if (left || right) hits.push({ o, flip: !!(right && !M().teq(o.n1, team)) });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => String(b.o.start || "") < String(a.o.start || "") ? -1 : 1);
  const { o, flip } = hits[0];
  const p = o.p || [];
  const dec = o.dec || [];
  const map1 = o.map1 || [];
  const map2 = o.map2 || [];
  const i = flip ? 1 : 0, j = flip ? 0 : 1;
  return {
    team: flip ? o.n2 : o.n1,
    opp: flip ? o.n1 : o.n2,
    start: o.start || null,
    src: "our data",
    win: p[i] != null ? +p[i] : null,
    lose: p[j] != null ? +p[j] : null,
    decWin: dec[i] != null ? +dec[i] : null,
    decLose: dec[j] != null ? +dec[j] : null,
    map1Win: map1[i] != null ? +map1[i] : null,
    map2Win: map2[i] != null ? +map2[i] : null,
    at: o.at || null
  };
}

export function findBoardLine(store, player, stat, period, opp) {
  const GM = M();
  const st = stat === "hs" ? "hs" : "kills";
  const per = period || "Maps 1-2";
  const rows = store.lines || [];
  const matches = [];
  for (const l of rows) {
    const lst = /head/i.test(l.stat || "") || String(l.stat || "").toLowerCase() === "hs" ? "hs" : /kill/i.test(l.stat || "") ? "kills" : null;
    if (lst !== st) continue;
    const lp = findPlayer(store, l.player, l.team) || (GM.norm(l.player) === GM.norm(player.name) ? player : null);
    if (!lp || GM.norm(lp.name) !== GM.norm(player.name)) continue;
    const pTeam = currentTeam(store, player) || player.team;
    const lpTeam = lp ? (currentTeam(store, lp) || lp.team) : "";
    if (l.team && pTeam && !GM.teq(l.team, pTeam) && !GM.teq(lpTeam, pTeam) && !GM.teq(l.team, player.team) && !GM.teq(lp.team, player.team)) continue;
    const lper = periodOf(l.period || "Maps 1-2") || l.period || "Maps 1-2";
    if (lper !== per) continue;
    if (opp && l.opponent && !GM.teq(l.opponent, opp)) continue;
    matches.push(l);
  }
  return matches[0] || null;
}

function evFor(store, team, opp, start) {
  if (!opp) return [null, null];
  return M().matchEv(ensureCtx(store), team, opp, start || new Date().toISOString(), store.games);
}

export function gradeIntent(intent, store) {
  const p = hydratePlayer(store, intent.player);
  if (!p) return { missing: true, reason: "no player" };
  let stat = intent.stat === "hs" ? "hs" : "kills";
  if (intent.stat && intent.stat !== "hs" && intent.stat !== "kills" && intent.stat !== "hsp") {
    // hs% is not a prop line
    if (intent.stat === "hsp") return { missing: true, reason: "hs% is not a prop line" };
  }
  const period = intent.period || "Maps 1-2";
  let line = intent.line, book = "", odds, opp = intent.opp || "", start = "", source = "asked";
  const board = findBoardLine(store, p, stat, period, opp || null);
  if (board) {
    const boardLine = +board.line;
    if (line == null || line === boardLine) {
      line = boardLine;
      book = board.book || "";
      odds = board.odds;
      opp = opp || board.opponent || "";
      start = board.starts_at || "";
      source = "board";
    }
  }
  if (line == null || isNaN(line)) return { missing: true, reason: "no line" };
  const team = currentTeam(store, p) || p.team;
  const evr = evFor(store, team, opp, start || intent.start);
  const startAt = start || intent.start || "";
  const before = startAt ? String(startAt).slice(0, 10) : undefined;
  let maps;
  try { maps = (M().confirmedMaps && opp) ? (M().confirmedMaps(ensureCtx(store), team, opp, startAt) || []) : []; } catch (e) { maps = []; }
  const m = M().grade(ensureCtx(store), p, stat, line, opp, {
    team, book, odds, period, ev: evr[0], before, maps
  });
  if (!m) return { missing: true, reason: "could not grade" };
  const lan = m.v1 && m.v1.lan && m.v1.lan.used ? { n: m.v1.lan.n, adr: m.v1.lan.adrLan, ev: evr[0] } : null;
  const parts = ((m.v1 && m.v1.parts) || []).map((x) => ({
    label: x.label, w: x.w, v: x.v, n: x.n, nLan: x.nLan
  }));
  const hits = m.hits || null;
  return {
    missing: false,
    source,
    board: board && source === "board" ? { book: board.book, line: +board.line, odds: board.odds, opponent: board.opponent, period: board.period, starts_at: board.starts_at } : (board ? { book: board.book, line: +board.line, note: "board line differs from the line that was asked" } : null),
    player: p.name,
    team: team,
    stat,
    line,
    period: m.period || period,
    opp: opp || "",
    book: book || "",
    odds: odds != null ? odds : null,
    start: start || "",
    proj: +(+m.proj).toFixed(1),
    edge: +(+m.edge).toFixed(1),
    grade: m.grade,
    pick: m.pick,
    pOver: m.pOver,
    pPick: m.pPick,
    be: m.be,
    edgePP: m.edgePP,
    reasons: m.reasons || [],
    bait: !!m.bait,
    lan,
    hits,
    parts,
    cap: m.gradeCap || null,
    stake: m.stake,
    model: m.model || "v1e"
  };
}

function pct(x) {
  return x == null || isNaN(x) ? "n/a" : (x * 100).toFixed(1) + "%";
}

function methodFacts() {
  return {
    kind: "method",
    text:
      "Our grader (model v1e) builds a projection as 35% last 10 series, 20% all logged series, 20% head-to-head vs the opponent, 15% vs teams of a similar rank tier, and 10% last 3 series, then a small ADR adjustment capped at 5%. " +
      "The pick is the side with the higher calibrated chance (Over if the projection is at or above the line on a tie). " +
      "The letter comes from the edge versus the book's break-even (American odds when we have them, else PrizePicks 57.7% / Underdog 53%): A+ is +18 points or more, A is +15, B+ is +12, B is +8, C+ is +5, C is +2, D is at or just above break-even, F is below break-even. The same letters are used on Overs and Unders. " +
      "LAN kills props and bait-flagged props (hit the line in each of the last 5 series) are capped at C+ and never get an A or B. Other filters do not change the letter or the pick. " +
      "Map 1 lines are graded on Map 1 only; Maps 1-2 lines are graded on the two-map series. " +
      "LAN matches use the player's LAN games for every input, blended with overall numbers when the LAN sample is thin. " +
      "Head-to-head counts from even one prior meeting (pulled toward the player's normal average when there are few meetings)."
  };
}

function playerStatFacts(intent, store) {
  const p = hydratePlayer(store, intent.player);
  if (!p) return { missing: true, reason: "no player in our data" };
  const logs = filterLogs(p, intent, store.seasonStart);
  if (!logs.length) return { missing: true, reason: "no matching maps in our data", player: p.name, team: p.team, ev: intent.ev, map: intent.map, window: intent.window };
  const hs = hsPct(logs);
  const kd = kdOf(logs);
  const adr = adrOf(logs);
  const kills = avgStat(logs, "kills");
  const hsAvg = avgStat(logs, "hs");
  const windowLabel = intent.window === "szn" ? "this season" : (typeof intent.window === "number" ? "last " + intent.window + " maps" : "all matching maps");
  const filterBits = [intent.ev, intent.map, intent.period, windowLabel].filter(Boolean);
  const series = (intent.period || intent.stat === "kills") ? seriesOf(store, p, intent.period || "Maps 1-2") : [];
  let seriesRows = series;
  if (intent.ev) seriesRows = seriesRows.filter((c) => c.ev === intent.ev);
  if (intent.window === "szn" && store.seasonStart) seriesRows = seriesRows.filter((c) => (c.date || "") >= store.seasonStart);
  else if (typeof intent.window === "number") seriesRows = seriesRows.slice(0, intent.window);
  const seriesKills = seriesRows.filter((c) => c.kills != null);
  const seriesHs = seriesRows.filter((c) => c.hs != null);
  const facts = {
    kind: "player_stat",
    missing: false,
    player: p.name,
    team: p.team,
    ev: intent.ev,
    map: intent.map,
    period: intent.period,
    window: intent.window,
    filters: filterBits,
    maps: logs.length,
    hs,
    kd,
    adr,
    kills,
    hsAvg,
    series: {
      period: intent.period || "Maps 1-2",
      n: seriesRows.length,
      avgKills: seriesKills.length ? +(sum(seriesKills, "kills") / seriesKills.length).toFixed(2) : null,
      avgHs: seriesHs.length ? +(sum(seriesHs, "hs") / seriesHs.length).toFixed(2) : null
    },
    ranks: {
      vrs: teamRank(store, p.team, "vrs"),
      world: teamRank(store, p.team, "world")
    }
  };
  return facts;
}

function formatFacts(bundle) {
  const lines = [];
  if (!bundle || bundle.missing) {
    lines.push("DATA STATUS: missing.");
    lines.push("Reason: " + ((bundle && bundle.reason) || "I don't have that in our data") + ".");
    if (bundle && bundle.player) lines.push("Player looked up: " + bundle.player + (bundle.team ? " (" + bundle.team + ")" : "") + ".");
    return lines.join("\n");
  }
  if (bundle.kind === "method") return bundle.text;
  if (bundle.kind === "player_stat") {
    const f = bundle;
    lines.push("Player: " + f.player + " (" + f.team + ").");
    if (f.filters && f.filters.length) lines.push("Filters: " + f.filters.join(", ") + ".");
    lines.push("Sample: " + f.maps + " maps in our data matching those filters.");
    if (f.hs && f.hs.hsp != null) lines.push("Headshot percentage: " + f.hs.hsp.toFixed(2) + "% (" + f.hs.hs + " headshots on " + f.hs.kills + " kills, " + f.hs.maps + " maps with both stats).");
    else lines.push("Headshot percentage: not available for this filter (no maps with both kills and headshots).");
    if (f.kills && f.kills.avg != null) lines.push("Average kills per map: " + f.kills.avg + " (" + f.kills.maps + " maps).");
    if (f.hsAvg && f.hsAvg.avg != null) lines.push("Average headshots per map: " + f.hsAvg.avg + ".");
    if (f.kd && f.kd.kd != null) lines.push("K/D: " + f.kd.kd + " (" + f.kd.kills + " kills, " + f.kd.deaths + " deaths).");
    if (f.adr && f.adr.adr != null) lines.push("ADR: " + f.adr.adr + " (" + f.adr.maps + " maps).");
    if (f.series && f.series.n) {
      lines.push(f.series.period + " series in this filter: " + f.series.n + (f.series.avgKills != null ? ", avg kills " + f.series.avgKills : "") + (f.series.avgHs != null ? ", avg headshots " + f.series.avgHs : "") + ".");
    }
    if (f.ranks && f.ranks.vrs) lines.push("Team VRS rank as of " + f.ranks.vrs.date + " (our data): #" + f.ranks.vrs.rank + " (" + f.ranks.vrs.points + " points, of " + f.ranks.vrs.of + ").");
    if (f.ranks && f.ranks.world) lines.push("Team world rank as of " + f.ranks.world.date + " (our data): #" + f.ranks.world.rank + " (" + f.ranks.world.points + " points, of " + f.ranks.world.of + ").");
    return lines.join("\n");
  }
  if (bundle.kind === "grade") {
    const g = bundle.grade;
    lines.push("These numbers come from our v1e grader, not from the language model.");
    lines.push("Player: " + g.player + " (" + g.team + ")." + (g.opp ? " Opponent: " + g.opp + "." : ""));
    lines.push("Prop: " + (g.stat === "hs" ? "Headshots" : "Kills") + " " + g.period + ", line " + g.line + (g.book ? " (" + g.book + ")" : "") + ".");
    lines.push("Source of the line: " + (g.source === "board" ? "the live board" : "the line the user asked about") + ".");
    if (g.board && g.source !== "board") lines.push("A different line is also on the board: " + g.board.line + (g.board.book ? " on " + g.board.book : "") + ".");
    lines.push("Projection: " + g.proj + ".");
    lines.push("Pick: " + g.pick + ".");
    lines.push("Letter grade: " + g.grade + ".");
    lines.push("Edge vs line: " + (g.edge >= 0 ? "+" : "") + g.edge + " (" + (g.edgePP >= 0 ? "+" : "") + (+g.edgePP).toFixed(1) + " pp vs break-even " + pct(g.be) + ").");
    lines.push("P(over): " + pct(g.pOver) + ". P(pick): " + pct(g.pPick) + ".");
    if (g.bait) lines.push("Bait flag: yes. He met or beat this line in each of the last 5 " + (g.period === "Map 1" ? "Map 1 maps" : "Maps 1-2 series") + ". Bait props are capped at C+ and never get an A or B.");
    else lines.push("Bait flag: no.");
    if (g.cap && g.cap.applied) lines.push("Letter cap: this grade was capped at " + g.grade + " from " + g.cap.preGrade + " because of " + String(g.cap.reason || "").replace("lan_kills", "a LAN kills prop").replace("bait", "the bait flag") + ".");
    if (g.lan) lines.push("LAN data rule is on: this is graded as a LAN match, using " + g.player + "'s LAN " + (g.period === "Map 1" ? "Map 1s" : "series") + " (" + g.lan.n + " in sample), blended with overall when thin.");
    if (g.parts && g.parts.length) {
      lines.push("Projection mix: " + g.parts.filter((x) => x.v != null).map((x) => x.label + " " + Number(x.v).toFixed(1) + " × " + Number(x.w).toFixed(2)).join("; ") + ".");
    }
    if (g.hits) {
      const fmt = (k, lab) => {
        const v = g.hits[k];
        if (!v) return null;
        return lab + " " + v[0] + "/" + v[1];
      };
      const bits = ["l5", "L5", "l10", "L10", "l20", "L20", "h2h", "H2H", "szn", "SZN"].reduce((a, _, i, arr) => {
        if (i % 2) return a;
        const t = fmt(arr[i], arr[i + 1]);
        return t ? a.concat(t) : a;
      }, []);
      if (bits.length) lines.push("Hit rates vs this line (overs): " + bits.join(", ") + ".");
    }
    if (g.reasons && g.reasons.length) lines.push("Filters (do not change the letter): " + g.reasons.join("; ") + ".");
    if (bundle.context && bundle.context.odds) {
      const o = bundle.context.odds;
      lines.push("Match context from our data (not used in the letter): " + o.team + " win chance " + pct(o.win) + " vs " + o.opp + (o.map1Win != null ? ", map 1 chance " + pct(o.map1Win) : "") + (o.map2Win != null ? ", map 2 chance " + pct(o.map2Win) : "") + ".");
    }
    if (bundle.context && bundle.context.maps) {
      const top = bundle.context.maps.maps.slice(0, 5).map((r) => r.map + " pick " + r.pickPct + "% (" + r.played + " played)").join("; ");
      if (top) lines.push("Pick tendencies from our data for " + bundle.context.maps.team + " (as of " + bundle.context.maps.asof + "): " + top + ".");
    }
    return lines.join("\n");
  }
  if (bundle.kind === "team" || bundle.kind === "rank" || bundle.kind === "odds" || bundle.kind === "maps") {
    if (bundle.team) lines.push("Team: " + bundle.team + ".");
    if (bundle.vrs) lines.push("VRS rank as of " + bundle.vrs.date + " (our data): #" + bundle.vrs.rank + " with " + bundle.vrs.points + " points (of " + bundle.vrs.of + " teams in this snapshot).");
    if (bundle.world) lines.push("World rank as of " + bundle.world.date + " (our data): #" + bundle.world.rank + " with " + bundle.world.points + " points (of " + bundle.world.of + ").");
    if (bundle.odds) {
      const o = bundle.odds;
      lines.push("Odds from our data vs " + o.opp + " (start " + (o.start || "n/a") + "): win chance " + pct(o.win) + ", decimal " + (o.decWin != null ? o.decWin : "n/a") + ", map 1 " + pct(o.map1Win) + ", map 2 " + pct(o.map2Win) + ".");
    }
    if (bundle.maps && bundle.maps.maps) {
      lines.push("Team map stats and pick tendencies from our data as of " + bundle.maps.asof + ": " + bundle.maps.maps.map((r) => r.map + " " + r.played + " maps, pick " + r.pickPct + "%, " + r.rounds + " rounds").join("; ") + ".");
    }
    if (bundle.games && bundle.games.length) {
      lines.push("Upcoming or live games in our slate: " + bundle.games.map((g) => g.team1 + " vs " + g.team2 + " (" + (g.ev || "setting unknown") + ", " + (g.status || "") + ", " + (g.start || "") + ")").join("; ") + ".");
    }
    if (lines.length <= 1) {
      lines.push("DATA STATUS: missing.");
      lines.push("Reason: I don't have that in our data.");
    }
    return lines.join("\n");
  }
  return "DATA STATUS: missing.\nReason: I don't have that in our data.";
}

function teamBundle(intent, store) {
  const team = intent.team || (intent.player && intent.player.team);
  if (!team) return { missing: true, reason: "no team in our data" };
  const games = (store.games || []).filter((g) => M().teq(g.team1, team) || M().teq(g.team2, team)).slice(0, 4);
  const bundle = {
    kind: intent.intent === "rank" ? "rank" : intent.intent === "odds" ? "odds" : intent.intent === "maps" ? "maps" : "team",
    missing: false,
    team,
    vrs: teamRank(store, team, "vrs"),
    world: teamRank(store, team, "world"),
    maps: teamMapStats(store, team),
    odds: matchOdds(store, team, intent.opp),
    games
  };
  if (!bundle.vrs && !bundle.world && !bundle.maps && !bundle.odds && !bundle.games.length) {
    bundle.missing = true;
    bundle.reason = "I don't have that in our data";
  }
  return bundle;
}

export function answerQuestion(question, store, parsed) {
  const intent = parsed || parseQuestion(question, store);
  let bundle;
  if (intent.intent === "method") bundle = Object.assign({ missing: false }, methodFacts());
  else if (intent.intent === "grade") {
    const g = gradeIntent(intent, store);
    if (g.missing) bundle = { missing: true, reason: g.reason, player: intent.player && intent.player.name, team: intent.player && intent.player.team };
    else {
      const ctx = {};
      if (g.opp || intent.opp) ctx.odds = matchOdds(store, g.team, g.opp || intent.opp);
      ctx.maps = teamMapStats(store, g.team);
      bundle = { kind: "grade", missing: false, grade: g, context: ctx };
    }
  } else if (intent.intent === "player_stat") bundle = playerStatFacts(intent, store);
  else if (intent.intent === "rank" || intent.intent === "odds" || intent.intent === "maps" || intent.intent === "team") bundle = teamBundle(intent, store);
  else if (intent.player) bundle = playerStatFacts(intent, store);
  else if (intent.team) bundle = teamBundle(intent, store);
  else bundle = { missing: true, reason: "I don't have that in our data" };

  const grade = bundle && bundle.kind === "grade" && bundle.grade && !bundle.grade.missing ? bundle.grade : null;
  return {
    intent: {
      intent: intent.intent,
      player: intent.player ? intent.player.name : null,
      team: intent.team || (intent.player && intent.player.team) || null,
      opp: intent.opp || null,
      stat: intent.stat,
      line: intent.line,
      period: intent.period,
      ev: intent.ev,
      map: intent.map,
      window: intent.window
    },
    missing: !!(bundle && bundle.missing),
    facts: bundle,
    factText: formatFacts(bundle),
    grade: grade ? {
      player: grade.player,
      team: grade.team,
      stat: grade.stat,
      line: grade.line,
      period: grade.period,
      opp: grade.opp,
      book: grade.book,
      odds: grade.odds,
      start: grade.start,
      pick: grade.pick,
      grade: grade.grade,
      proj: grade.proj,
      edge: grade.edge,
      pOver: grade.pOver,
      pPick: grade.pPick,
      bait: grade.bait,
      lan: !!grade.lan,
      cap: grade.cap || null,
      source: grade.source,
      model: grade.model
    } : null
  };
}

// GPModel.joinRenamed for the compact rows: one entry per player of a renamed team, under the newest name.
function joinRenamedRows(compact, GM) {
  const S = compact.s || [], cols = compact.cols || [], di = cols.indexOf("date"), mi = cols.indexOf("mid"), ni = cols.indexOf("n");
  const newest = (p) => (p.rows || []).reduce((m, r) => { const d = String(S[r[di]] || ""); return d > m ? d : m; }, "");
  const at = {}, out = [];
  for (const p of compact.players || []) {
    const t = GM.tn(p.team), k = GM.RENAMED[t] === 1 ? GM.norm(p.name) + "|" + t : null;
    if (k === null || !(k in at)) { if (k !== null) at[k] = out.length; out.push(p); continue; }
    let a = out[at[k]], b = p;
    if (newest(a) < newest(p)) { b = a; a = p; }
    const seen = new Set((a.rows || []).map((r) => r[mi] + "|" + r[ni]));
    out[at[k]] = Object.assign({}, a, { rows: (a.rows || []).concat((b.rows || []).filter((r) => !seen.has(r[mi] + "|" + r[ni]))) });
  }
  return out;
}

export function makeStore(raw) {
  const GM = M();
  const strength = raw.strength || null;
  const games = (raw.games && raw.games.games) ? raw.games.games : (raw.games || []);
  const lines = (raw.lines && raw.lines.lines) ? raw.lines.lines : (raw.lines || []);
  const src = raw.players || {};
  const compact = src && src.fmt === 2 ? src : null;
  let players, ranks, seasonStart, updated;
  if (compact) {
    // Keep the compact fmt-2 rows as-is. Decoding all 1,800+ players at once
    // blows the Worker's 128 MB memory limit and Ask Glocky fails to load data.
    players = joinRenamedRows(compact, GM).map(function (p) {
      return { name: p.name, team: p.team, _src: p };
    });
    ranks = compact.ranks || {};
    seasonStart = compact.season_start || "2026-01-01";
    updated = compact.updated || null;
  } else {
    const decoded = GM.decodePlayers(src) || src || {};
    players = GM.joinRenamed(decoded.players || []);
    ranks = decoded.ranks || {};
    seasonStart = decoded.season_start || "2026-01-01";
    updated = decoded.updated || null;
  }
  const exact = new Map();
  const teams = new Map();
  for (const p of players) {
    for (const k of playerNameKeys(p.name)) {
      if (!exact.has(k)) exact.set(k, []);
      exact.get(k).push(p);
    }
    if (p.team) {
      const tk = GM.tn(p.team);
      if (tk && !teams.has(tk)) teams.set(tk, p.team);
    }
  }
  // also index Cito team names
  const pts = ((((strength || {}).rankings || {}).vrs || []).slice(-1)[0] || {}).points || {};
  for (const t of Object.keys(pts)) {
    const tk = GM.tn(t);
    if (tk && !teams.has(tk)) teams.set(tk, t);
  }
  for (const g of games) {
    for (const t of [g.team1, g.team2]) {
      const tk = GM.tn(t);
      if (tk && !teams.has(tk)) teams.set(tk, t);
    }
  }
  const store = {
    players, ranks, strength, games, lines,
    seasonStart, updated,
    index: { exact },
    teams
  };
  if (compact) store._compact = compact;
  // ctx is built lazily so a simple stat question does not walk every
  // player's logs. Tests and graders can still read store.ctx as usual.
  Object.defineProperty(store, "ctx", {
    configurable: true,
    enumerable: true,
    get() {
      if (!this._ctx) this._ctx = buildCtx(this);
      return this._ctx;
    },
    set(v) { this._ctx = v; }
  });
  return store;
}

export const _test = { currentTeam, playerOnTeam, parseLine, parseWindow, parseEv, parseStat, periodOf, hsPct, filterLogs, findBoardLine, formatFacts, methodFacts, MAPS, playerNameKeys };
