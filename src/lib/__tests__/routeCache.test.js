// GET route handlers never cache, and the keepalive tells the truth.
// Run with: node src/lib/__tests__/routeCache.test.js
//
// Next 14.2 gives a route handler with only a GET export `revalidate =
// false` unless it says otherwise, and `dynamic = "force-dynamic"` does not
// change that: every fetch the handler makes lands in the Data Cache and is
// answered from it next time (app-route/module.js sets `revalidate ??= false`; patch-fetch.js
// "auto cache"). A route with a POST export gets `revalidate = 0` and is not
// affected. `fetchCache = "force-no-store"` is the switch that stops it.
//
// 1. SOURCE SCAN: every route.js under src/app that exports GET also exports
//    fetchCache = "force-no-store".
// 2. The REAL keepalive route against a scripted Supabase: a real GET
//    (select id, limit 1), ok only on a 200 — a 526, an empty 404, a 503 and
//    a dead network are failures.
//
// What a unit test can't show — Next's own cache — is shown by
// scripts/fetch-cache/stub-test.mjs, which runs a production build against a
// stub Supabase.

import { register } from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
register("./helpers/alias-loader.mjs", import.meta.url);

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://stub.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "stub-anon-key";

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n    ${err.message}`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error("ASSERT FAILED: " + msg); }

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const APP = join(ROOT, "src/app");

function routeFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...routeFiles(p));
    else if (/^route\.(js|mjs|ts|tsx|jsx)$/.test(name)) out.push(p);
  }
  return out;
}

// ——— scripted Supabase ———
let calls = [];
let script = () => { throw new Error("no script set"); };
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const method = (init.method || (typeof input === "object" && input.method) || "GET").toUpperCase();
  calls.push({ url, method });
  return script({ url, method });
};
const respond = (status, body, type = "application/json") => () =>
  new Response(body, { status, headers: body == null ? {} : { "content-type": type } });

async function main() {
  console.log("\nRoute cache");

  await test("every GET route handler exports fetchCache = \"force-no-store\"", () => {
    const files = routeFiles(APP);
    assert(files.length >= 10, `found only ${files.length} route files — the scan is looking in the wrong place`);
    const gets = files.filter((f) => /export\s+(async\s+)?function\s+GET\b|export\s+const\s+GET\b|export\s*\{[^}]*\bGET\b/.test(readFileSync(f, "utf8")));
    assert(gets.length >= 3, `expected at least the three GET routes, found ${gets.length}`);
    const missing = gets.filter((f) => !/export\s+const\s+fetchCache\s*=\s*["']force-no-store["']/.test(readFileSync(f, "utf8")));
    assert(missing.length === 0, `GET routes without fetchCache = "force-no-store": ${missing.map((f) => relative(ROOT, f)).join(", ")}`);
  });

  await test("the keepalive keeps force-dynamic beside it", () => {
    const src = readFileSync(join(APP, "api/keepalive/route.js"), "utf8");
    assert(/export\s+const\s+dynamic\s*=\s*["']force-dynamic["']/.test(src), "keepalive lost force-dynamic");
    assert(!/head:\s*true/.test(src), "keepalive went back to a HEAD");
  });

  const { GET } = await import("@/app/api/keepalive/route.js");

  await test("a 200 with rows is ok, through ONE real GET: select id, limit 1", async () => {
    calls = [];
    script = respond(200, "[]");
    const res = await GET();
    const body = await res.json();
    assert(res.status === 200 && body.ok === true, `expected ok, got ${res.status} ${JSON.stringify(body)}`);
    assert(calls.length === 1, `expected one call, got ${calls.length}`);
    const u = new URL(calls[0].url);
    assert(calls[0].method === "GET", `expected GET, got ${calls[0].method}`);
    assert(u.pathname === "/rest/v1/wine_profiles", `path ${u.pathname}`);
    assert(u.searchParams.get("select") === "id", `select ${u.searchParams.get("select")}`);
    assert(u.searchParams.get("limit") === "1", `limit ${u.searchParams.get("limit")}`);
  });

  await test("five calls are five requests", async () => {
    calls = [];
    script = respond(200, "[]");
    for (let i = 0; i < 5; i++) await GET();
    assert(calls.length === 5, `expected 5, got ${calls.length}`);
  });

  for (const [label, status, body, type] of [
    ["a 526 (Cloudflare, project down)", 526, "<html>origin SSL error</html>", "text/html"],
    ["an empty 404", 404, null],
    ["a 503", 503, JSON.stringify({ message: "paused" })],
    ["a 200 that isn't rows", 200, JSON.stringify({ not: "rows" })],
  ]) {
    await test(`${label} is a failure`, async () => {
      calls = [];
      script = respond(status, body, type);
      const res = await GET();
      const out = await res.json();
      assert(res.status === 500 && out.ok === false, `expected 500 ok:false, got ${res.status} ${JSON.stringify(out)}`);
      assert(calls.length === 1, `expected one call, got ${calls.length}`);
    });
  }

  await test("a dead network is a failure", async () => {
    calls = [];
    script = () => { throw new TypeError("fetch failed"); };
    const res = await GET();
    const out = await res.json();
    assert(res.status === 500 && out.ok === false, `expected 500 ok:false, got ${res.status} ${JSON.stringify(out)}`);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
