import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { handleDarts, cleanWidget, widgetUrl } from "../darts_api.js";
import { readFileSync } from "node:fs";
const mod = { exports: {} };
new (createRequire(import.meta.url)("node:vm").Script)("(function(module){" + readFileSync(new URL("../darts.js", import.meta.url), "utf8") + "\n})").runInThisContext()(mod);
const { parse, frame } = mod.exports;
const KEY = "test-admin", HASH = createHash("sha256").update(KEY).digest("hex");
const kv = () => { const m = new Map(); return { get: async (k, t) => m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null, put: async (k, v) => { m.set(k, v); } }; };
const req = (method, body, key = KEY) => new Request("https://x.test/admin/darts", { method, headers: { ...(key ? { "X-Admin-Key": key } : {}), "content-type": "application/json" }, body: body && JSON.stringify(body) });
const W = { id: "a1", title: "180s", h: 500, src: "https://dartslytics.com/embed/180s?x=1" };

test("customers cannot read or save", async () => {
  const env = { BETA: kv() };
  for (const k of [null, "wrong"]) for (const [m, b] of [["GET"], ["PUT", { widgets: [W] }]]) assert.equal((await handleDarts(req(m, b, k), env, HASH)).status, 403);
});
test("admin saves and reads back", async () => {
  const env = { BETA: kv() };
  assert.equal((await handleDarts(req("PUT", { widgets: [W] }), env, HASH)).status, 200);
  assert.deepEqual((await (await handleDarts(req("GET"), env, HASH)).json()).widgets, [W]);
});
test("other sites are refused and nothing is saved", async () => {
  const env = { BETA: kv() };
  assert.equal((await handleDarts(req("PUT", { widgets: [W, { ...W, src: "https://evil.com/dartslytics.com" }] }), env, HASH)).status, 400);
  assert.deepEqual((await (await handleDarts(req("GET"), env, HASH)).json()).widgets, []);
  for (const u of ["http://dartslytics.com/a", "https://dartslytics.com.evil.com/", "https://evildartslytics.com/", "javascript:alert(1)", "https://a@dartslytics.com/"]) assert.equal(widgetUrl(u), "", u);
  assert.equal(cleanWidget({ id: "a", code: "<script src=https://evil.com></script>" }), null);
});
test("pasted code is understood", () => {
  assert.deepEqual(parse('<iframe width="100%" height="620" src="https://www.dartslytics.com/w/1?a=1&amp;b=2"></iframe>'), { src: "https://www.dartslytics.com/w/1?a=1&b=2", h: 620 });
  assert.equal(parse("https://dartslytics.com/widgets/top").src, "https://dartslytics.com/widgets/top");
  assert.ok(parse('<div id="d"></div><script src="https://dartslytics.com/w.js"></script>').code);
  for (const bad of ["", "hello", "https://evil.com/x", '<iframe src="https://evil.com/?dartslytics.com"></iframe>']) assert.ok(parse(bad).error, bad);
});
test("script embeds cannot reach the admin login", () => {
  const f = frame({ id: "a", title: "x", h: 400, code: '<script src="https://dartslytics.com/w.js"></script>' });
  assert.ok(!f.includes("allow-same-origin")); assert.ok(!f.includes("<script"));
});
