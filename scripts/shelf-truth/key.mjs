// The answer key: every distinct wine on every photo, read as carefully as
// we can afford — claude-opus-5-5 at full resolution, a shelf row at a time.
//
//   node scripts/shelf-truth/key.mjs <work-dir> [only]
//
// <work-dir> is what prepare.py made (clean/ + photos.json). For each photo:
//   1. one layout call on the whole photo: where the price rails run, and the
//      section signs (text and where they hang);
//   2. one call per shelf row, cropped from the clean photo at full
//      resolution with ~15% overlap above and below, asked for the bottles
//      standing on that row's rail and the tags on it;
//   3. rows merged (a wine read twice in an overlap is one wine), each wine
//      given the section sign that hangs over it.
// Writes <work-dir>/key.json and <work-dir>/key-calls.json (every call's
// seconds, tokens and cost). About $0.25–0.40 a photo.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { call, imageJobs, b64, pool, fold, resizedSize, TIERS } from "./lib.mjs";

const MODEL = "claude-opus-5-5";
const [work, only] = process.argv.slice(2);
if (!work) { console.error("usage: node key.mjs <work-dir> [only]"); process.exit(1); }
const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const cropDir = join(work, "key-crops");
mkdirSync(cropDir, { recursive: true });

const nul = (type) => ({ anyOf: [{ type }, { type: "null" }] });

const LAYOUT_SCHEMA = {
  type: "object",
  properties: {
    rails: {
      type: "array",
      description: "Every shelf edge that carries price tags, top to bottom",
      items: {
        type: "object",
        properties: { y: { type: "number", description: "Centre of the price-tag strip, as a fraction of the image height (0 top, 1 bottom)" } },
        required: ["y"], additionalProperties: false,
      },
    },
    signs: {
      type: "array",
      description: "Section signs (CABERNET, SPARKLING…) hung over the shelves — not price tags, not bottle labels",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          x0: { type: "number" }, x1: { type: "number" }, y: { type: "number" },
        },
        required: ["text", "x0", "x1", "y"], additionalProperties: false,
      },
    },
  },
  required: ["rails", "signs"], additionalProperties: false,
};

const LAYOUT_PROMPT = `This is a photo of wine shelves in a store. Map its layout, nothing else.

rails: every horizontal shelf edge that carries price tags, top to bottom. For each, y is the vertical centre of the tag strip as a fraction of the image height (0 = top edge, 1 = bottom edge). Include a rail that is partly cut off at the top or bottom if its tags show. Shelves in a side bay at the far left or right edge count only if most of their tags are visible.

signs: every section sign hung over or on the shelves (a category name such as CABERNET, OTHER RED VARIETALS, SPARKLING, ROSE) — its text exactly as printed, the horizontal span it covers (x0, x1 as fractions of the width) and its vertical centre y. Price tags, shelf talkers about one wine, and bottle labels are not section signs.`;

const WINE_SCHEMA = {
  type: "object",
  properties: {
    wines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "The wine as the label and the tag show it: producer, wine, vintage if shown" },
          tag_text: nul("string"),
          price: nul("number"),
          unit_price: nul("number"),
          unit_price_text: nul("string"),
          labels: {
            type: "array",
            items: {
              type: "object",
              properties: { text: { type: "string" }, kind: { type: "string", enum: ["label", "sale"] } },
              required: ["text", "kind"], additionalProperties: false,
            },
          },
          sale_price: nul("number"),
          was_price: nul("number"),
          size: nul("string"),
          color: { anyOf: [{ type: "string", enum: ["red", "white", "rosé", "sparkling", "orange", "dessert"] }, { type: "null" }] },
          grape: nul("string"),
          region: nul("string"),
          country: nul("string"),
          facings: { type: "integer" },
          x: { type: "number" },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          note: nul("string"),
        },
        required: ["name", "tag_text", "price", "unit_price", "unit_price_text", "labels", "sale_price", "was_price", "size", "color", "grape", "region", "country", "facings", "x", "confidence", "note"],
        additionalProperties: false,
      },
    },
  },
  required: ["wines"], additionalProperties: false,
};

const rowPrompt = (target, hasTags) => `This image is one shelf row cut from a photo of wine shelves in a store. You are building an answer key, so be exact and say when you are unsure.

Report the bottles standing on the shelf whose price rail runs ${hasTags ? `about ${Math.round(target * 100)}% of the way down this image` : "below the bottom edge of this image (its tags are not visible)"}, ${hasTags ? "and the price tags on that rail" : "with price null"}. Bottles of the row above or below that show at the top or bottom edge belong to other crops: skip them.

One entry per distinct wine (a wine with three bottles side by side is one entry, facings 3). Pair each wine with its own tag: the tag usually sits on the rail under the bottles, but tags are not always centred under them — use the producer and wine name printed on the tag to pair them, never position alone. A tag with no bottle above it (sold out) is still a wine: report it with facings 0.

For each wine:
- name: producer, wine name and vintage as the bottle label and the tag show them. If the label can't be read, use the tag's wording.
- tag_text: everything printed on the tag, verbatim, line by line separated by " | ". null if no tag can be paired.
- price: the BOTTLE price — the large price you would pay for one bottle. Never the unit price (a small price per ounce, per liter or per 100ml printed beside it). If a sale price is printed, price is the sale price. null if you can't read it; never guess.
- unit_price and unit_price_text: the small per-unit price and its unit as printed ("$2.56 / oz"), or null.
- labels: every badge or flag on the tag or attached to it, verbatim ("Great Price", "Local", "Organic", "Staff Pick", "Sale", "Prime member deal"). kind "sale" only when it marks a temporary markdown (a sale, a member deal, a yellow or blue sale tag); a store's standing label ("Great Price") is kind "label".
- sale_price / was_price: only when the tag prints a sale price and a regular price; otherwise null.
- size: only if not 750ml ("1.5L", "375ml", "3L box", "4-pack 250ml cans"); else null.
- color, grape, region, country: only when the label or the tag shows them (a grape or place printed on the bottle or tag). Don't infer from your knowledge of the producer.
- facings: how many bottles of it stand side by side on this row (0 if only the tag).
- x: the horizontal centre of its bottles (or its tag) as a fraction of the image width.
- confidence: high when you read both name and price clearly; medium when one is partly guessed; low when both are.
- note: anything a checker should know (tag cut off, tag under the wrong bottle, two tags for one wine), else null.`;

async function keyPhoto(photo) {
  const src = join(work, "clean", `${photo.stem}.jpg`);
  const { width: W, height: H } = photo;
  const calls = [];

  // 1. Layout, on the whole photo at the size Opus would see it
  const [lw, lh] = resizedSize(W, H, TIERS.high);
  const layoutPath = join(cropDir, `${photo.stem}-layout.jpg`);
  imageJobs([{ src, dst: layoutPath, size: [lw, lh], quality: 92 }]);
  const layout = await call({
    model: MODEL, effort: "low", schema: LAYOUT_SCHEMA, maxTokens: 8000, label: `${photo.stem} layout`,
    content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(layoutPath) } }, { type: "text", text: LAYOUT_PROMPT }],
  });
  calls.push(layout);
  if (!layout.json) throw new Error(`${photo.stem}: layout failed — ${layout.error || layout.text.slice(0, 200)}`);
  const rails = layout.json.rails.map((r) => r.y).filter((y) => y > 0 && y < 1.02).sort((a, b) => a - b);
  const signs = layout.json.signs;

  // 2. Rows: bottles between the rail above and their own rail, tags included
  const TAG = 0.035; // a tag hangs about this far below the rail's centre line
  const rows = rails.map((y, k) => ({ top: k === 0 ? 0 : rails[k - 1] + TAG, bottom: Math.min(1, y + TAG), rail: y, hasTags: true }));
  const lastBottom = rails.length ? Math.min(1, rails.at(-1) + TAG) : 0;
  if (1 - lastBottom > 0.12) rows.push({ top: lastBottom, bottom: 1, rail: null, hasTags: false });

  const rowCalls = await pool(rows, 4, async (row, k) => {
    const h = row.bottom - row.top;
    const top = Math.max(0, row.top - 0.15 * h), bottom = Math.min(1, row.bottom + 0.15 * h);
    const box = [0, top * H, W, bottom * H];
    const [cw, ch] = resizedSize(W, Math.round((bottom - top) * H), TIERS.high);
    const path = join(cropDir, `${photo.stem}-row${k + 1}.jpg`);
    imageJobs([{ src, dst: path, box, size: [cw, ch], quality: 92 }]);
    const target = row.rail == null ? null : (row.rail - top) / (bottom - top);
    const res = await call({
      model: MODEL, schema: WINE_SCHEMA, maxTokens: 24000, label: `${photo.stem} row ${k + 1}`,
      content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(path) } }, { type: "text", text: rowPrompt(target, row.hasTags) }],
    });
    return { row: k + 1, res };
  });

  // 3. Merge
  const wines = [];
  for (const { row, res } of rowCalls) {
    calls.push(res);
    if (!res.json) { console.error(`${photo.stem} row ${row}: ${res.error || res.stop_reason || "no JSON"}`); continue; }
    for (const w of res.json.wines) {
      const dup = wines.find((o) => fold(o.name) === fold(w.name) && o.price === w.price && Math.abs(o.x - w.x) < 0.08);
      if (dup) { dup.facings = Math.max(dup.facings, w.facings); continue; }
      wines.push({ ...w, row });
    }
  }
  const sectionFor = (x) => {
    if (!signs.length) return null;
    const over = signs.filter((s) => x >= Math.min(s.x0, s.x1) - 0.02 && x <= Math.max(s.x0, s.x1) + 0.02);
    const pool = over.length ? over : signs;
    return pool.slice().sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - x) - Math.abs((b.x0 + b.x1) / 2 - x))[0].text;
  };
  wines.sort((a, b) => a.row - b.row || a.x - b.x);
  const byRow = {};
  const out = wines.map((w) => {
    byRow[w.row] = (byRow[w.row] || 0) + 1;
    return { id: `${photo.stem}-${w.row}.${byRow[w.row]}`, ...w, position: byRow[w.row], section: sectionFor(w.x) };
  });
  return { photo: photo.stem, rails, signs, wines: out, calls };
}

const todo = photos.filter((p) => !only || p.stem.includes(only));
const results = await pool(todo, 3, async (p) => {
  const r = await keyPhoto(p);
  const cost = r.calls.reduce((s, c) => s + c.cost, 0);
  console.log(`${p.stem}: ${r.rails.length} rails, ${r.signs.length} signs, ${r.wines.length} wines — $${cost.toFixed(3)}, ${r.calls.length} calls`);
  return r;
});

// Keep earlier photos when re-running one
let prior = { photos: {} }, priorCalls = { photos: {} };
try { prior = JSON.parse(readFileSync(join(work, "key.json"), "utf8")); priorCalls = JSON.parse(readFileSync(join(work, "key-calls.json"), "utf8")); } catch { /* first run */ }
for (const r of results) {
  prior.photos[r.photo] = { rails: r.rails, signs: r.signs, wines: r.wines };
  priorCalls.photos[r.photo] = r.calls.map(({ json, text, ...c }) => ({ ...c, stopped: c.stop_reason }));
}
prior.model = MODEL;
writeFileSync(join(work, "key.json"), JSON.stringify(prior, null, 1) + "\n");
writeFileSync(join(work, "key-calls.json"), JSON.stringify(priorCalls, null, 1) + "\n");
const total = Object.values(priorCalls.photos).flat().reduce((s, c) => s + c.cost, 0);
console.log(`key: ${Object.values(prior.photos).reduce((s, p) => s + p.wines.length, 0)} wines over ${Object.keys(prior.photos).length} photos — key cost so far $${total.toFixed(2)}`);
