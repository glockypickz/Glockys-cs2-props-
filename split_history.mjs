// Cloudflare build step (wrangler "build.command"): Cloudflare refuses any site file over 25 MiB, and
// lines_history.json has outgrown that. This splits it into hist_parts/*.part (raw JSON text of a run of
// entries, under 8 MB each) plus hist_parts/meta.json. The Worker stitches them back into the same
// lines_history.json for the admin (worker.js, adminHistory). lines_history.json itself is not uploaded
// (.assetsignore) and is never changed here, so every script that reads or writes it works as before.
import fs from "node:fs";
const SRC = "lines_history.json", DIR = "hist_parts", MAX = 8 * 1024 * 1024;
fs.rmSync(DIR, { recursive: true, force: true });
fs.mkdirSync(DIR);
let data = { updated: null, entries: [] };
try { data = JSON.parse(fs.readFileSync(SRC, "utf8")); } catch (e) { console.log("split_history: no readable", SRC, "-", e.message); }
const parts = [];
let cur = [], size = 0;
for (const e of data.entries || []) {
  const s = JSON.stringify(e);
  if (cur.length && size + s.length + 1 > MAX) { parts.push(cur.join(",")); cur = []; size = 0; }
  cur.push(s); size += s.length + 1;
}
if (cur.length) parts.push(cur.join(","));
parts.forEach((p, i) => fs.writeFileSync(`${DIR}/${i}.part`, p));
const head = {}; for (const k of Object.keys(data)) if (k !== "entries") head[k] = data[k];
fs.writeFileSync(`${DIR}/meta.json`, JSON.stringify({ head, parts: parts.length, entries: (data.entries || []).length }));
console.log(`split_history: ${(data.entries || []).length} entries -> ${parts.length} parts`);
