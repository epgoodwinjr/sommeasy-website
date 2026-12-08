// A production build of the app against a stub Supabase: every call the
// keepalive makes must reach the stub, and a failure must come back as one.
//
// Usage: node scripts/fetch-cache/stub-test.mjs <appDir> [--no-build]
//
// Builds <appDir> (a CHECKOUT, not this one — the build bakes the stub's URL
// into .next) with NEXT_PUBLIC_SUPABASE_URL pointing at a local stub, runs
// `next start`, and drives the route over HTTP. A unit test can't show
// Next's Data Cache; this can: before fetchCache = "force-no-store", five
// keepalive calls made ONE request and a 526 still said ok.
//
//   git worktree add --detach /tmp/sx HEAD && ln -s "$PWD/node_modules" /tmp/sx/
//   node scripts/fetch-cache/stub-test.mjs /tmp/sx
import http from "node:http";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const appDir = resolve(process.argv[2] || ".");
const skipBuild = process.argv.includes("--no-build");
const STUB_PORT = 54329;
const APP_PORT = 3459;

let hits = [];
let mode = {};
const stub = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    hits.push({ method: req.method, path: u.pathname });
    const handler = mode[u.pathname];
    const [status, payload, type] = handler ? handler() : [404, null];
    res.writeHead(status, payload == null ? {} : { "content-type": type || "application/json" });
    res.end(payload == null ? undefined : payload);
  });
});
await new Promise((r) => stub.listen(STUB_PORT, "127.0.0.1", r));

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${STUB_PORT}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "stub-anon-key",
  NEXT_TELEMETRY_DISABLED: "1",
};
function run(cmd, args, opts = {}) {
  return spawn(cmd, args, { cwd: appDir, env, stdio: opts.quiet ? "ignore" : "inherit", ...opts });
}
if (!skipBuild) {
  const code = await new Promise((r) => run("npx", ["next", "build"]).on("exit", r));
  if (code !== 0) { console.error("build failed"); process.exit(1); }
}
const server = run("npx", ["next", "start", "-p", String(APP_PORT)], { stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", () => {}); server.stderr.on("data", () => {});
const base = `http://127.0.0.1:${APP_PORT}`;
for (let i = 0; i < 100; i++) {
  try { await fetch(`${base}/login`); break; } catch { await new Promise((r) => setTimeout(r, 300)); }
}

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? `\n    ${detail}` : ""}`); }
}
const count = (method, path) => hits.filter((h) => h.method === method && h.path === path).length;

try {
  console.log("\nkeepalive");
  hits = [];
  mode = { "/rest/v1/wine_profiles": () => [200, "[]"] };
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await fetch(`${base}/api/keepalive`)).status);
  check("five calls reach Supabase five times", count("GET", "/rest/v1/wine_profiles") === 5,
    `stub saw ${JSON.stringify(hits)}; route said ${statuses}`);
  check("each said ok", statuses.every((s) => s === 200), `statuses ${statuses}`);

  mode = { "/rest/v1/wine_profiles": () => [526, "<html>down</html>", "text/html"] };
  let r = await fetch(`${base}/api/keepalive`);
  check("a 526 comes back as a failure", r.status === 500, `got ${r.status} ${await r.text()}`);

  mode = { "/rest/v1/wine_profiles": () => [404, null] };
  r = await fetch(`${base}/api/keepalive`);
  check("an empty 404 comes back as a failure", r.status === 500, `got ${r.status} ${await r.text()}`);

} finally {
  server.kill("SIGTERM");
  stub.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
