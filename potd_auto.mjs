// Daily Pick of the Day (GitHub Actions: .github/workflows/potd.yml). No API keys needed except the Discord webhook.
// Serves this repo on localhost, opens the site in headless Chromium, and lets the POTD tab (window.GPPotdAuto in app.js)
// pick today's best prop that has not started (MIN_GRADE or better, no combos or flagged props) and record the video.
// Then posts the video + caption to Discord (DISCORD_WEBHOOK_URL) and saves it to potd_out/ (kept as a run artifact).
// Display only: it never changes a grade, a lock or a data file.
import http from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { extname, join, normalize, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = dirname(fileURLToPath(import.meta.url));
const MIN_GRADE = process.env.MIN_GRADE || "B";
const HOOK = process.env.DISCORD_WEBHOOK_URL || "";
const OUT = join(ROOT, "potd_out");
const DISCORD_MAX = 9.5 * 1024 * 1024; // Discord's upload limit for webhooks is 10 MB on servers without boosts
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };

const server = http.createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  if (p.startsWith("..")) { res.writeHead(403); return res.end(); }
  try { const b = await readFile(join(ROOT, p || "index.html")); res.writeHead(200, { "Content-Type": TYPES[extname(p || "index.html")] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

async function discord(payload, file) {
  if (!HOOK) { console.log("DISCORD_WEBHOOK_URL is not set: not posting."); return; }
  const fd = new FormData();
  fd.append("payload_json", JSON.stringify({ username: "Glocky Pick of the Day", ...payload }));
  if (file) fd.append("files[0]", new Blob([file.buf], { type: file.type }), file.name);
  const r = await fetch(HOOK, { method: "POST", body: fd });
  if (!r.ok) throw new Error(`Discord said ${r.status}: ${(await r.text()).slice(0, 300)}`);
  console.log("Posted to Discord.");
}

let code = 0;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.GPPotdAuto && window.GPPotdAuto.ready(), null, { timeout: 90000 });
  await page.waitForTimeout(2000); // photos / logos lists
  const r = await page.evaluate((minGrade) => new Promise((ok) => window.GPPotdAuto.make({ minGrade, bps: 3500000 }, ok)), MIN_GRADE);
  if (r.error) throw new Error(r.error);
  if (r.none) {
    console.log(`No pick today: ${r.checked} graded props left for ${r.day}, best letter ${r.best || "none"}, need ${MIN_GRADE} or better.`);
  } else {
    const buf = Buffer.from(r.b64, "base64");
    await mkdir(OUT, { recursive: true });
    await writeFile(join(OUT, r.name), buf);
    await writeFile(join(OUT, "caption.txt"), r.caption);
    console.log(`Made ${r.name} (${(buf.length / 1048576).toFixed(1)} MB): ${r.pick.player} ${r.pick.pick} ${r.pick.line} ${r.pick.stat} (${r.pick.grade}, ${r.pick.book}).`);
    if (buf.length <= DISCORD_MAX) await discord({ content: r.caption }, { buf, name: r.name, type: r.ext === "mp4" ? "video/mp4" : "video/webm" });
    else await discord({ content: r.caption + "\n\n(The video was too big for Discord. Download it from today's GitHub run.)" });
  }
} catch (e) {
  console.error("Pick of the Day failed:", e.message);
  code = 1;
} finally {
  await browser.close();
  server.close();
}
process.exit(code);
