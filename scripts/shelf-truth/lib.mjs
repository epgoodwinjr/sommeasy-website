// Shared pieces of the shelf-truth harness: the key, the client, the image
// helper, the price table and one call wrapper that keeps what happened.
//
// The only network host anything here touches is api.anthropic.com. No
// Supabase client, no account, no wine_events (Part B's palate read lives in
// the Shelf test folder, not here).

import { register } from "node:module";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";

export const REPO = new URL("../../", import.meta.url);
export const HERE = new URL("./", import.meta.url);
register(new URL("src/lib/__tests__/helpers/alias-loader.mjs", REPO));

// The key the dev server uses — read, never printed
const envFile = new URL(".env.local", REPO);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^(ANTHROPIC_API_KEY|ANTHROPIC_MODEL)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
process.env.E2E_DISABLE_RATE_LIMIT = "1";
if (!process.env.ANTHROPIC_API_KEY) {
  console.error("No ANTHROPIC_API_KEY (environment or .env.local).");
  process.exit(1);
}

export const client = new Anthropic({ timeout: 300000, maxRetries: 2 });
export { Anthropic };

// $/MTok. Sonnet 4.6 is rateLimit.js's own table; the others are the
// published first-party prices (Dec 2026) — rateLimit.js doesn't list them.
export const PRICES = {
  "claude-sonnet-4-6": { input: 3, output: 15, source: "rateLimit.js" },
  "claude-sonnet-5-5": { input: 2, output: 10, source: "published price" },
  "claude-sonnet-5-6": { input: 2, output: 10, source: "published price" },
  "claude-opus-5-5": { input: 4, output: 20, source: "published price" },
};
export function costUSD(model, usage) {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for ${model} in PRICES`);
  const inTok = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  return (inTok * p.input + (usage.output_tokens || 0) * p.output) / 1e6;
}

// Vision limits (the claude-api skill's vision-coordinates table): the
// standard tier is 1568px and 1568 visual tokens, the high-resolution tier
// (Claude 4.7 and later) 2576px and 4784 tokens; a token is a 28px square.
export const TIERS = { standard: { edge: 1568, tokens: 1568 }, high: { edge: 2576, tokens: 4784 } };
export function tierOf(model) {
  return /sonnet-4-6|opus-4-6|sonnet-4-5|haiku-4-5/.test(model) ? TIERS.standard : TIERS.high;
}
const pyRound = (x) => { const f = Math.floor(x); const d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
export function resizedSize(width, height, { edge, tokens }) {
  const fits = (w, h) => Math.ceil(w / 28) * 28 <= edge && Math.ceil(h / 28) * 28 <= edge && Math.ceil(w / 28) * Math.ceil(h / 28) <= tokens;
  if (fits(width, height)) return [width, height];
  if (height > width) { const [h, w] = resizedSize(height, width, { edge, tokens }); return [w, h]; }
  const aspect = width / height;
  let lo = 1, hi = width;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (fits(mid, Math.max(pyRound(mid / aspect), 1))) lo = mid; else hi = mid;
  }
  return [lo, Math.max(pyRound(lo / aspect), 1)];
}
export const visualTokens = (w, h) => Math.ceil(w / 28) * Math.ceil(h / 28);

// Crop and resize through img.py (Pillow): jobs [{src, dst, box?, size?, quality?}]
export function imageJobs(jobs) {
  if (!jobs.length) return;
  execFileSync("python3", ["-I", new URL("img.py", HERE).pathname, JSON.stringify(jobs)], { stdio: ["ignore", "ignore", "inherit"] });
}
export const b64 = (path) => readFileSync(path).toString("base64");

// One Messages call, timed, with what it cost and what it said. Thinking
// blocks are dropped from the text; a refusal or a truncation is recorded.
export async function call({ model, system, content, schema, maxTokens = 16000, thinking, effort, label }) {
  const req = { model, max_tokens: maxTokens, messages: [{ role: "user", content }] };
  if (system) req.system = system;
  if (schema) req.output_config = { format: { type: "json_schema", schema } };
  if (effort) req.output_config = { ...(req.output_config || {}), effort };
  if (thinking) req.thinking = thinking;
  const started = Date.now();
  let res, error = null;
  try {
    res = await client.messages.create(req);
  } catch (e) {
    error = `${e.status || ""} ${e.message}`.trim().slice(0, 300);
  }
  const seconds = (Date.now() - started) / 1000;
  if (!res) return { label, model, seconds, error, usage: null, cost: 0, text: "", json: null };
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  let json = null;
  // A refusal or a reply that never matched the schema is not an answer
  if (!["refusal", "schema_enforcement_failed"].includes(res.stop_reason)) try { json = JSON.parse(text); } catch { /* recorded as text */ }
  const usage = res.usage;
  return {
    label, model: res.model, seconds, error: null, stop_reason: res.stop_reason,
    usage: { in: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0), out: usage.output_tokens || 0 },
    cost: costUSD(model, usage), text, json,
  };
}

// Run tasks with at most `n` in flight
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// Folded name key: lowercase, no accents, letters and digits only
export function fold(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
}
