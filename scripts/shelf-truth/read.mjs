// Read every photo with one setup and keep what came back.
//
//   node scripts/shelf-truth/read.mjs <work-dir> <A1|A2|A3|A3b|A4> [only, comma-separated]
//
//   A1  today's scanner as production runs it: compress-a1.mjs's image
//       (MatchList's compressImage: 1200px, quality 0.7) through the REAL
//       /api/parse-wine-list POST handler, on CLAUDE_MODEL. Whatever comes
//       back is kept — wines, Path B text, or the no_wines error. A
//       pass-through fetch keeps the call's tokens and the raw reply.
//   A2  the shelf brief on CLAUDE_MODEL at the most it can see: the photo cut
//       into a top and a bottom half overlapping by 15% of the height, each
//       sent at its standard-tier size (≤1568px, ≤1568 visual tokens), both
//       at once; the halves merged.
//   A3  the shelf brief on claude-sonnet-5-5 (high-resolution tier, ≤2576px,
//       ≤4784 visual tokens), the whole photo, thinking off.
//   A3b A3 with the round-two brief (SHELF_BRIEF_2).
//   A4  the round-two brief on claude-sonnet-5-6: the same image limits and
//       prices as 5.5 (docs, Dec 2026). Its thinking can't be turned off, so it
//       runs at low effort, the nearest thing to A3's.
//
// Writes <work-dir>/reading-<setup>.json. Seconds are wall time per photo (for
// A2, the slower of the two halves). Only api.anthropic.com is contacted.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, call, imageJobs, b64, pool, resizedSize, TIERS, costUSD, visualTokens } from "./lib.mjs";
import { SHELF_BRIEF, SHELF_SCHEMA, SHELF_BRIEF_2, SHELF_SCHEMA_2 } from "./brief.mjs";
import { mergeReadings } from "./match.mjs";

const [work, setup, only] = process.argv.slice(2);
if (!work || !["A1", "A2", "A3", "A3b", "A4"].includes(setup)) { console.error("usage: node read.mjs <work-dir> <A1|A2|A3|A3b|A4> [only]"); process.exit(1); }
const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const { CLAUDE_MODEL } = await import(new URL("src/lib/anthropicConfig.js", REPO).href);
const dir = join(work, `img-${setup}`);
mkdirSync(dir, { recursive: true });

// ── A1: the real route ──
let routePOST = null;
const captured = [];
if (setup === "A1") {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("api.anthropic.com")) {
      const copy = res.clone();
      copy.json().then((j) => captured.push(j)).catch(() => captured.push(null));
    }
    return res;
  };
  const log = console.log.bind(console);
  console.log = (...args) => {
    const line = args.map(String).join(" ");
    if (/^\[(parse-wine-list|wine \d+)\]/.test(line) || line.startsWith('{"type":"claude_usage"')) return;
    log(...args);
  };
  ({ POST: routePOST } = await import(new URL("src/app/api/parse-wine-list/route.js", REPO).href));
}

async function readA1(photo) {
  const imageBase64 = b64(join(work, "a1", `${photo.stem}.jpg`));
  const before = captured.length;
  const started = Date.now();
  const res = await routePOST(new Request("http://localhost/api/parse-wine-list", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64, mimeType: "image/jpeg" }),
  }));
  const data = await res.json();
  const seconds = (Date.now() - started) / 1000;
  await new Promise((r) => setTimeout(r, 50));
  const reply = captured[before] || null;
  const usage = reply?.usage ? { in: reply.usage.input_tokens, out: reply.usage.output_tokens } : null;
  return {
    status: res.status, source: data.source || null, error: data.error || null, errorType: data.errorType || null,
    rawText: data.wines ? null : (data.rawText || null),
    wines: Array.isArray(data.wines) ? data.wines : [],
    seconds, usage, cost: reply?.usage ? costUSD(CLAUDE_MODEL, reply.usage) : 0, model: reply?.model || CLAUDE_MODEL,
    images: [{ w: 900, h: 1200 }],
  };
}

async function readA2(photo) {
  const { width: W, height: H } = photo;
  const halves = [[0, 0.575], [0.425, 1]];
  const parts = await Promise.all(halves.map(async ([t, b], i) => {
    const box = [0, Math.round(t * H), W, Math.round(b * H)];
    const [w, h] = resizedSize(W, box[3] - box[1], TIERS.standard);
    const path = join(dir, `${photo.stem}-${i ? "bottom" : "top"}.jpg`);
    imageJobs([{ src: join(work, "clean", `${photo.stem}.jpg`), dst: path, box, size: [w, h], quality: 90 }]);
    const note = i ? "This is the bottom part of a photo of store shelves (the top part is read separately)." : "This is the top part of a photo of store shelves (the bottom part is read separately).";
    const r = await call({
      model: CLAUDE_MODEL, schema: SHELF_SCHEMA, maxTokens: 8192, label: `${photo.stem} ${i ? "bottom" : "top"}`,
      content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(path) } }, { type: "text", text: `${note}\n\n${SHELF_BRIEF}` }],
    });
    return { ...r, image: { w, h, tokens: visualTokens(w, h) } };
  }));
  const wines = mergeReadings(parts.map((p) => p.json?.wines || []));
  return {
    page_kind: parts.map((p) => p.json?.page_kind || null),
    wines, seconds: Math.max(...parts.map((p) => p.seconds)),
    usage: { in: parts.reduce((s, p) => s + (p.usage?.in || 0), 0), out: parts.reduce((s, p) => s + (p.usage?.out || 0), 0) },
    cost: parts.reduce((s, p) => s + p.cost, 0), model: parts[0].model,
    error: parts.map((p) => p.error || (p.json ? null : `no JSON (${p.stop_reason})`)).filter(Boolean).join("; ") || null,
    images: parts.map((p) => p.image), halves: parts.map((p) => ({ n: p.json?.wines?.length ?? null, seconds: p.seconds, usage: p.usage })),
    halfWines: parts.map((p) => p.json?.wines || []),
  };
}

// The whole photo in one call
const WHOLE = {
  A3: { model: "claude-sonnet-5-5", brief: SHELF_BRIEF, schema: SHELF_SCHEMA, maxTokens: 12000, thinking: { type: "between_tools" } },
  A3b: { model: "claude-sonnet-5-5", brief: SHELF_BRIEF_2, schema: SHELF_SCHEMA_2, maxTokens: 16000, thinking: { type: "between_tools" } },
  A4: { model: "claude-sonnet-5-6", brief: SHELF_BRIEF_2, schema: SHELF_SCHEMA_2, maxTokens: 24000, effort: "low" },
};
async function readWhole(photo) {
  const { model, brief, schema, ...options } = WHOLE[setup];
  const [w, h] = resizedSize(photo.width, photo.height, TIERS.high);
  const path = join(dir, `${photo.stem}.jpg`);
  imageJobs([{ src: join(work, "clean", `${photo.stem}.jpg`), dst: path, size: [w, h], quality: 90 }]);
  const r = await call({
    model, schema, ...options, label: photo.stem,
    content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(path) } }, { type: "text", text: brief }],
  });
  return {
    page_kind: r.json?.page_kind || null, wines: r.json?.wines || [], seconds: r.seconds, usage: r.usage, cost: r.cost, model: r.model,
    error: r.error || (r.json ? null : `no JSON (${r.stop_reason})`), images: [{ w, h, tokens: visualTokens(w, h) }],
  };
}

const reader = { A1: readA1, A2: readA2 }[setup] || readWhole;
const wanted = (only || "").split(",").filter(Boolean);
const todo = photos.filter((p) => !wanted.length || wanted.some((o) => p.stem.includes(o)));
// A1 one at a time (the fetch capture is ordered); the others three at once
const results = await pool(todo, setup === "A1" ? 1 : 3, async (p) => {
  const r = await reader(p);
  console.log(`${setup} ${p.stem}: ${r.wines.length} wines, ${r.seconds.toFixed(1)}s, ${r.usage?.in ?? "?"} in / ${r.usage?.out ?? "?"} out, $${r.cost.toFixed(4)}${r.error ? ` — ${r.error}` : ""}`);
  return [p.stem, r];
});

const file = join(work, `reading-${setup}.json`);
let out = { setup, photos: {} };
try { out = JSON.parse(readFileSync(file, "utf8")); } catch { /* first run */ }
out.model = WHOLE[setup]?.model || CLAUDE_MODEL;
for (const [stem, r] of results) out.photos[stem] = r;
writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
const all = Object.values(out.photos);
console.log(`${setup}: ${all.reduce((s, r) => s + r.wines.length, 0)} wines over ${all.length} photos, $${all.reduce((s, r) => s + r.cost, 0).toFixed(3)}`);
