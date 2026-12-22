// The answer key: every distinct wine on every photo, read as carefully as
// we can afford — claude-opus-5-5 at full resolution, a shelf row at a time.
//
//   node scripts/shelf-truth/key.mjs <work-dir> <layout|crops|rows|tidy> [only]
//
// <work-dir> is what prepare.py made (clean/ + photos.json). Three stages, so
// the crops can be looked at before the expensive one is paid for:
//   layout  one call on each whole photo: is it shelves or a floor display;
//           where each price rail runs and how far down its tags HANG; where a
//           floor display's price signs stand. Writes layouts.json.
//   crops   cuts what `rows` will send into key-crops/, from layouts.json.
//           Free. LOOK AT THEM: a hanging tag must not be cut.
//   rows    reads the crops and merges them into key.json.
// `only` takes stems, comma-separated (5630,5634).
//
// Shelves: one crop per rail, from the rail above down to the lowest tag that
// hangs from this rail. When the photo is so wide that its tags are small, a
// row is cut into two overlapping columns, so a crop is never shrunk much.
// Floor displays: one call with two images, the whole photo and a closer view
// of the band the signs stand in; wines are read by sign and carton.
// Wines are merged by item code first, then by name and price.
// key-calls.json keeps every call's seconds, tokens and cost.
//
// (captures/grocery-1's key was made by this file's first version: rails only,
// a fixed 3.5% of tag below each, no item codes. It is in git history.)

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { call, imageJobs, b64, pool, fold, resizedSize, TIERS } from "./lib.mjs";
import { nameSim, nameSimBoth, sameCode, codeKey } from "./match.mjs";

const MODEL = "claude-opus-5-5";
const [work, stage, only] = process.argv.slice(2);
if (!work || !["layout", "crops", "rows", "tidy"].includes(stage)) { console.error("usage: node key.mjs <work-dir> <layout|crops|rows|tidy> [only]"); process.exit(1); }
const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
const wanted = (only || "").split(",").filter(Boolean);
const todo = photos.filter((p) => !wanted.length || wanted.some((o) => p.stem.includes(o)));
const cropDir = join(work, "key-crops");
mkdirSync(cropDir, { recursive: true });
const read = (f, fallback) => { try { return JSON.parse(readFileSync(join(work, f), "utf8")); } catch { return fallback; } };
const write = (f, data) => writeFileSync(join(work, f), JSON.stringify(data, null, 1) + "\n");
const image = (path) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64(path) } });

const nul = (type) => ({ anyOf: [{ type }, { type: "null" }] });
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const num = { type: "number" };

// ── Layout ──
const LAYOUT_SCHEMA = obj({
  layout: { type: "string", enum: ["shelves", "floor_display"] },
  rails: { type: "array", items: obj({ x_left: num, x_right: num, y_left: num, y_right: num, tags_bottom: num }) },
  bottles_below_last_rail: { type: "boolean" },
  strip_width: nul("number"),
  price_signs: { type: "array", items: obj({ x0: num, x1: num, y0: num, y1: num }) },
  section_signs: { type: "array", items: obj({ text: { type: "string" }, x0: num, x1: num, y: num }) },
});

const layoutPrompt = (w, h) => `This is a photo taken in a wine store. The image is ${w} pixels wide and ${h} pixels high. Map its layout, nothing else. Every coordinate is in absolute pixels of this image, origin at the top left.

layout: "shelves" when the bottles stand on shelves whose price tags are on the shelf edge under them; "floor_display" when they stand in open cartons on the floor with the price signs standing above them.

For shelves:
- rails: every shelf edge that carries price tags, top to bottom, in the main shelving unit. Skip other aisles seen behind it. For each: x_left and x_right, where the shelf starts and ends in the photo; y_left and y_right, the height of the centre of the price strip at those two ends (they differ when the shelf runs at a slant); tags_bottom, the LOWEST point reached by anything that hangs from this rail: sale tags and printed cards often hang far below the strip, down in front of the bottles of the next shelf. Include a rail partly cut off at the top or bottom of the photo if any of its tags show.
- bottles_below_last_rail: true when more bottles stand below the last rail you listed, on a shelf whose own tags are out of the photo.
- strip_width: the typical width in pixels of the small white price strips on the rails, or null if there are none.
- price_signs: empty.

For a floor display:
- price_signs: the box of every price sign whose printed side shows, including ones cut off at the photo's edge and ones further back. rails empty, bottles_below_last_rail false, strip_width null.

section_signs, in both: signs that name a category of wine (CABERNET, SPARKLING, FRANCE) over the shelves, with the horizontal span they cover and their vertical centre. Price tags, cards about one wine and bottle labels are not section signs.`;

async function layoutOf(photo) {
  const [w, h] = resizedSize(photo.width, photo.height, TIERS.high);
  const path = join(cropDir, `${photo.stem}-layout.jpg`);
  imageJobs([{ src: join(work, "clean", `${photo.stem}.jpg`), dst: path, size: [w, h], quality: 92 }]);
  const res = await call({ model: MODEL, effort: "low", schema: LAYOUT_SCHEMA, maxTokens: 8000, label: `${photo.stem} layout`, content: [image(path), { type: "text", text: layoutPrompt(w, h) }] });
  if (!res.json) throw new Error(`${photo.stem}: layout failed — ${res.error || res.stop_reason}`);
  const j = res.json, X = (v) => Math.min(1, Math.max(0, v / w)), Y = (v) => Math.min(1, Math.max(0, v / h));
  return { res, layout: {
    layout: j.layout,
    rails: j.rails.map((r) => ({ x0: X(r.x_left), x1: X(r.x_right), yLeft: Y(r.y_left), yRight: Y(r.y_right), tagsBottom: Y(r.tags_bottom) }))
      .sort((a, b) => (a.yLeft + a.yRight) - (b.yLeft + b.yRight)),
    bottlesBelow: j.bottles_below_last_rail, stripWidth: j.strip_width == null ? null : j.strip_width / w,
    priceSigns: j.price_signs.map((s) => ({ x0: X(s.x0), x1: X(s.x1), y0: Y(s.y0), y1: Y(s.y1) })),
    signs: j.section_signs.map((s) => ({ text: s.text, x0: X(s.x0), x1: X(s.x1), y: Y(s.y) })),
  } };
}

// ── Crops ──
const NARROW = 0.1;    // strips narrower than this share of the width: cut rows into two columns
const SEAM = 0.14;     // the columns' overlap, as a share of the row's width
export function planCrops(L) {
  if (L.layout === "floor_display") {
    const ys = L.priceSigns.flatMap((s) => [s.y0, s.y1]);
    const band = ys.length ? [Math.max(0, Math.min(...ys) - 0.03), Math.min(1, Math.max(...ys) + 0.03)] : [0, 0.6];
    return [{ row: 1, kind: "floor", box: [0, 0, 1, 1], band: [0, band[0], 1, band[1]] }];
  }
  const rows = L.rails.map((r, k) => {
    const above = k ? L.rails[k - 1] : null;
    const top = above ? Math.min(above.yLeft, above.yRight) : 0;
    const lowest = Math.max(r.tagsBottom, r.yLeft + 0.035, r.yRight + 0.035);
    return { row: k + 1, kind: "row", rail: r, above, x0: Math.max(0, r.x0 - 0.03), x1: Math.min(1, r.x1 + 0.03), top: Math.max(0, top - 0.01), bottom: Math.min(1, lowest + 0.025) };
  });
  const last = L.rails.at(-1);
  if (L.bottlesBelow && last) rows.push({ row: rows.length + 1, kind: "untagged", rail: null, above: last, x0: Math.max(0, last.x0 - 0.03), x1: Math.min(1, last.x1 + 0.03), top: Math.min(last.yLeft, last.yRight), bottom: 1 });
  const split = L.stripWidth != null && L.stripWidth < NARROW;
  return rows.flatMap((r) => {
    const w = r.x1 - r.x0;
    if (!split || w < 0.55) return [{ ...r, box: [r.x0, r.top, r.x1, r.bottom], col: null }];
    const mid = (r.x0 + r.x1) / 2, half = (SEAM / 2) * w;
    return [{ ...r, box: [r.x0, r.top, mid + half, r.bottom], col: "left" }, { ...r, box: [mid - half, r.top, r.x1, r.bottom], col: "right" }];
  });
}

function cut(photo, box, path) {
  const px = [box[0] * photo.width, box[1] * photo.height, box[2] * photo.width, box[3] * photo.height].map(Math.round);
  const size = resizedSize(px[2] - px[0], px[3] - px[1], TIERS.high);
  imageJobs([{ src: join(work, "clean", `${photo.stem}.jpg`), dst: path, box: px, size, quality: 92 }]);
  return size;
}
const cropPath = (photo, c) => join(cropDir, `${photo.stem}-row${c.row}${c.col ? `-${c.col}` : ""}.jpg`);

// ── Reading a crop ──
const WINE_SCHEMA = obj({
  wines: {
    type: "array",
    items: obj({
      name: { type: "string" }, tag_text: nul("string"), item_code: nul("string"),
      price: nul("number"), was_price: nul("number"), quoted_price: nul("number"), unit_price: nul("number"), unit_price_text: nul("string"),
      labels: { type: "array", items: obj({ text: { type: "string" }, kind: { type: "string", enum: ["label", "sale"] } }) },
      size: nul("string"),
      color: { anyOf: [{ type: "string", enum: ["red", "white", "rosé", "sparkling", "orange", "dessert"] }, { type: "null" }] },
      grape: nul("string"), region: nul("string"), country: nul("string"),
      facings: { type: "integer" }, x: num, y: num,
      confidence: { type: "string", enum: ["high", "medium", "low"] }, note: nul("string"),
    }),
  },
});

const FIELDS = `This store can put up to three tags on one wine. Read them all together as ONE wine:
1. a white strip on the rail: the regular price, a barcode, a short name, an item code, the size, a price per ounce;
2. a white and red "Sale" tag hanging over or below that strip: "Now Only: $28.99 / You Save: $3.00", while the strip still shows the regular price;
3. a bigger card. A green "Premium Collection" card repeats the REGULAR price even when the wine is on sale. A purple "Chairman's Selection" card prints the price, then "Quoted at $30*" and "Save $10.01".

For each wine:
- name: producer, wine name and vintage as the bottle label and the tags show them. If the label can't be read, use the tag's wording.
- tag_text: the wording of its tags, verbatim, line by line separated by " | ", one tag after another. LEAVE OUT tasting notes, winemaker's notes, review quotes and scores, the type / body / sweetness / oak chart, sale dates, the small number in the corner of a sale tag, handwritten numbers, shelf-position codes and barcode digits. null if none of its tags can be seen.
- item_code: the store's item number, digits only, as printed on the strip or the card ("Code 100066212", or a bare "000084580"). It is NOT the row of digits under a barcode. null if you can't read every digit; never guess one.
- price: what you pay for one bottle: the "Now Only" price when there is one, otherwise the regular price. Never the price per ounce, never the "You Save" amount. null if it is hidden, cut off or unreadable; never guess.
- was_price: the store's own regular price, only when the wine is on sale and the regular price can be read; otherwise null.
- quoted_price: the "Quoted at" figure on a Chairman's Selection card. It was never this store's price, so it is never was_price. Otherwise null.
- unit_price, unit_price_text: the price per ounce and how it is printed, or null.
- labels: the store's badges on its tags, verbatim. "Premium Collection" and "Chairman's Selection" are kind "label"; "Sale" is kind "sale". Scores and medals are not labels.
- size: only if not 750ml ("1.5L", "375ml"); else null.
- color, grape, region, country: only when the label or a tag shows them. Don't infer them from your knowledge of the producer.
- confidence: high when you read both name and price clearly; medium when one is partly guessed; low when both are.
- note: anything a checker should know (a tag cut off or folded, glare on a price, the card and the strip disagreeing), in a few words, else null. No dates and no store numbers.`;

const pct = (v) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
function rowPrompt(c, w, h) {
  const inCrop = (y) => (y - c.box[1]) / (c.box[3] - c.box[1]);
  const mid = (r) => { const cx = (c.box[0] + c.box[2]) / 2, t = r.x1 > r.x0 ? (cx - r.x0) / (r.x1 - r.x0) : 0.5; return r.yLeft + (r.yRight - r.yLeft) * t; };
  const where = c.kind === "untagged"
    ? `Report the bottles standing on the lowest shelf in this image. Their own rail is out of the photo, so unless one of their tags shows, tag_text and every price are null.`
    : `Report the bottles standing on the shelf whose price rail runs about ${pct(inCrop(mid(c.rail)))} of the way down this image, and every tag on that rail or hanging from it.`;
  const above = c.above ? `\n\nThe rail of the shelf ABOVE runs along the top of this image, about ${pct(inCrop(mid(c.above)))} of the way down, and its tags and cards hang into the picture, some as far as ${pct(inCrop(c.above.tagsBottom))}, in front of the necks of the bottles you are reading. Those tags belong to the wines above. Skip them, and never give one of their prices to a bottle below them.` : "";
  const side = c.col ? `\n\nThis image is the ${c.col} part of the row; the ${c.col === "left" ? "right" : "left"} part is read separately and overlaps it. Report a wine cut by the ${c.col === "left" ? "right" : "left"} edge too, with what you can see of it.` : "";
  return `This image is one shelf row cut from a photo of wine shelves in a store. It is ${w} pixels wide and ${h} high. You are building an answer key, so be exact and say when you are unsure.

${where} Bottles of the shelf below that show at the bottom edge belong to another image: skip them.${above}${side}

One entry per distinct wine (three bottles side by side are one entry, facings 3; the same wine in two sizes is two entries). Pair each wine with its own tags by the producer and wine name printed on them, never by position alone: tags are not always centred under their bottles. A tag with no bottle above it is still a wine: report it with facings 0.

${FIELDS}
- facings: how many bottles of it stand side by side at the front of this row (0 if only the tag).
- x, y: the centre of its price tag in pixels of this image (of its bottles, if it has no tag).`;
}
const floorPrompt = (w, h) => `The first image is a photo of a floor display in a wine store: bottles stand in open cartons, and the price sign for each wine stands ABOVE its cartons. The first image is ${w} pixels wide and ${h} high. The second image is a closer view of the band where the signs stand, from the same photo. You are building an answer key, so be exact and say when you are unsure.

Read the display by sign and carton. Match each sign to the cartons below it by the producer and wine name printed on the sign, the bottles and the boxes. One entry per distinct wine, even when it stands in several cartons, one above another. Also report:
- a sign cut off by the photo's edge or partly hidden, with what can be read of it (a price that isn't complete is null);
- a sign further back whose wine can be read;
- bottles whose sign is not in the photo, when their label can be read (tag_text and every price null).
Skip the backs of signs, and wine on the ordinary shelves behind.

${FIELDS}
- facings: how many bottles of it you can count at the front of its cartons.
- x, y: the centre of its price sign in pixels of the FIRST image (of its bottles, if its sign isn't in the photo).`;

async function readCrop(photo, c) {
  if (c.kind === "floor") {
    const whole = join(cropDir, `${photo.stem}-whole.jpg`), band = join(cropDir, `${photo.stem}-band.jpg`);
    const [w, h] = cut(photo, c.box, whole);
    cut(photo, c.band, band);
    const res = await call({ model: MODEL, schema: WINE_SCHEMA, maxTokens: 24000, label: `${photo.stem} display`, content: [image(whole), image(band), { type: "text", text: floorPrompt(w, h) }] });
    return { res, w, h };
  }
  const path = cropPath(photo, c);
  const [w, h] = cut(photo, c.box, path);
  const res = await call({ model: MODEL, schema: WINE_SCHEMA, maxTokens: 24000, label: `${photo.stem} row ${c.row}${c.col ? ` ${c.col}` : ""}`, content: [image(path), { type: "text", text: rowPrompt(c, w, h) }] });
  return { res, w, h };
}

// ── Merging ──
const RANK = { high: 2, medium: 1, low: 0 };
const fullness = (w) => (w.price != null ? 4 : 0) + (w.item_code ? 2 : 0) + (w.tag_text ? 1 : 0) + RANK[w.confidence];
const agree = (a, b) => a == null || b == null || a === b;
export function sameWine(a, b) {
  if ((a.size || "") !== (b.size || "")) return false;
  if (sameCode(a.item_code, b.item_code)) return true;
  if (!agree(a.price, b.price)) return false;
  // The two columns of one row overlap: the same bottles, in words that may
  // differ (and in codes that may, when one column read a digit wrong)
  if (a.row === b.row && a.col !== b.col && Math.abs(a.x - b.x) < 0.12) return nameSim(a.name, b.name) >= 0.75 && nameSimBoth(a.name, b.name) >= 0.5;
  if (a.item_code && b.item_code) return false;
  // Anywhere else in the photo only the same words are the same wine
  return fold(a.name) === fold(b.name);
}
export function mergeWines(list) {
  const out = [];
  for (const w of list) {
    const o = out.find((k) => sameWine(k, w));
    if (!o) { out.push({ ...w }); continue; }
    const seam = o.row === w.row && Math.abs(o.x - w.x) < 0.12;
    const [best, other] = fullness(w) > fullness(o) ? [w, o] : [o, w];
    const merged = { ...best, facings: seam ? Math.max(o.facings, w.facings) : o.facings + w.facings };
    for (const [k, v] of Object.entries(other)) if (merged[k] == null || (Array.isArray(merged[k]) && !merged[k].length)) merged[k] = v;
    // One wine read twice and not the same way: the checker should look
    const clash = [["price", o.price, w.price], ["item code", codeKey(o.item_code), codeKey(w.item_code)]].filter(([, a, b]) => !agree(a, b)).map(([f, a, b]) => `read twice, ${f} ${a} and ${b}`);
    if (clash.length) { merged.note = [merged.note, ...clash].filter(Boolean).join("; "); merged.confidence = "low"; }
    out[out.indexOf(o)] = merged;
  }
  return out;
}

// ── The seam ──
// Where a row was cut into two overlapping columns, two things go wrong that
// merging by name and price can't see: a wine whose sale tag hangs at one end
// and whose card at the other is read once at each price, and a bottle sliced
// by the cut is listed as a wine of its own though the other column has it
// whole. Joins the first and drops the second, and says what it did.
export function tidySeams(wines, L) {
  const seams = {};
  for (const c of planCrops(L)) if (c.col) (seams[c.row] ||= {})[c.col] = c.box;
  const list = wines.map((w) => ({ ...w })), log = [];
  const bare = (w) => w.price == null && !w.tag_text;
  // Two wines of one region share its words ("Châteauneuf-du-Pape"): those say nothing
  const simPastRegion = (a, b) => {
    const place = new Set(`${a.region || ""} ${b.region || ""}`.split(/[^\p{L}]+/u).map(fold).filter((t) => t.length > 2));
    const rest = (n) => n.split(/[^\p{L}\p{N}]+/u).filter((t) => !place.has(fold(t))).join(" ");
    return nameSim(rest(a.name), rest(b.name));
  };
  // Nobody could say what it is, or only a fragment of its name shows
  const fragment = (w) => /\b(unidentified|unknown|cut off|cut by|partly read)\b|…|\.\.\./i.test(w.name);
  const join2 = (keep, lose, why) => {
    for (const [k, v] of Object.entries(lose)) if (keep[k] == null && k !== "note") keep[k] = v; // its note is about the half it was read in
    for (const l of lose.labels || []) if (!keep.labels.some((o) => fold(o.text) === fold(l.text))) keep.labels.push(l);
    keep.facings = Math.max(keep.facings, lose.facings);
    list.splice(list.indexOf(lose), 1);
    log.push(`${lose.id} "${lose.name}"${lose.price != null ? ` $${lose.price}` : ""} → ${keep.id} "${keep.name}"${keep.price != null ? ` $${keep.price}` : ""} (${why})`);
  };
  for (let again = true; again;) {
    again = false;
    pairs: for (const a of list) for (const b of list) {
      if (a === b || a.row !== b.row || !seams[a.row] || (a.size || "") !== (b.size || "") || !agree(a.color, b.color)) continue;
      const sim = simPastRegion(a, b), close = Math.abs(a.x - b.x) < 0.2;
      // a is the one kept
      let why = null;
      if (sim === 1 && close && a.price != null && a.was_price != null && b.was_price == null && a.was_price === b.price) why = "its sale tag and its card, read apart";
      else if (sim === 1 && close && a.price != null && a.price === b.price && fullness(a) >= fullness(b) && !(codeKey(a.item_code) && codeKey(b.item_code) && !sameCode(a.item_code, b.item_code)) && (fullness(a) > fullness(b) || a.name.length >= b.name.length)) why = "one tag, read in both columns";
      else if (sim === 1 && !bare(a) && bare(b)) why = "bottles in one column, tag in the other";
      if (why) { join2(a, b, why); again = true; break pairs; }
    }
  }
  for (const w of [...list]) {
    const s = seams[w.row];
    if (!s || w.price != null || w.facings > 2 || !fragment(w)) continue;
    if (Math.abs(w.x - s.left[2]) < 0.05 || Math.abs(w.x - s.right[0]) < 0.05) { list.splice(list.indexOf(w), 1); log.push(`${w.id} "${w.name}" dropped (sliced by the cut between columns)`); }
  }
  return { wines: list, log };
}
// Position and id, once the list is settled
function number(stem, wines) {
  const byRow = {};
  return wines.sort((a, b) => a.row - b.row || a.x - b.x).map(({ id, position, ...w }) => {
    byRow[w.row] = (byRow[w.row] || 0) + 1;
    return { id: `${stem}-${w.row}.${byRow[w.row]}`, ...w, position: byRow[w.row] };
  });
}

async function keyPhoto(photo, L) {
  const crops = planCrops(L);
  const reads = await pool(crops, 4, (c) => readCrop(photo, c));
  const wines = [];
  reads.forEach(({ res, w, h }, i) => {
    const c = crops[i];
    if (!res.json) { console.error(`${photo.stem} row ${c.row}${c.col ? ` ${c.col}` : ""}: ${res.error || res.stop_reason || "no JSON"} — RE-RUN THIS PHOTO`); return; }
    for (const wine of res.json.wines) {
      wines.push({ ...wine, row: c.row, col: c.col ?? null,
        x: +(c.box[0] + (wine.x / w) * (c.box[2] - c.box[0])).toFixed(4), y: +(c.box[1] + (wine.y / h) * (c.box[3] - c.box[1])).toFixed(4) });
    }
  });
  const sectionFor = (x) => L.signs.find((s) => x >= Math.min(s.x0, s.x1) - 0.02 && x <= Math.max(s.x0, s.x1) + 0.02)?.text ?? null;
  const merged = number(photo.stem, mergeWines(wines).map(({ col, ...w }) => ({ ...w, section: L.layout === "shelves" ? sectionFor(w.x) : null })));
  const tidy = tidySeams(merged, L);
  for (const line of tidy.log) console.log(`  ${line}`);
  return { wines: number(photo.stem, tidy.wines), raw: wines.length, calls: reads.map((r) => r.res), complete: reads.every((r) => r.res.json) };
}

// ── Stages ──
const slim = (calls) => calls.map(({ json, text, ...c }) => c);
const spent = (calls) => Object.values(calls.photos).flat().reduce((s, c) => s + c.cost, 0);
const calls = read("key-calls.json", { photos: {} });

if (stage === "layout") {
  const layouts = read("layouts.json", { photos: {} });
  await pool(todo, 4, async (p) => {
    const { res, layout } = await layoutOf(p);
    layouts.photos[p.stem] = layout;
    (calls.photos[p.stem] ||= []).push(...slim([res]));
    console.log(`${p.stem}: ${layout.layout}, ${layout.layout === "shelves" ? `${layout.rails.length} rails${layout.bottlesBelow ? " + an untagged row" : ""}, strip ${layout.stripWidth?.toFixed(3)}` : `${layout.priceSigns.length} signs`}, ${layout.signs.length} section signs → ${planCrops(layout).length} crops, $${res.cost.toFixed(3)}`);
  });
  write("layouts.json", layouts);
  write("key-calls.json", calls);
} else {
  const layouts = read("layouts.json", null);
  if (!layouts) throw new Error("no layouts.json — run the layout stage first");
  if (stage === "tidy") {
    // The seam step alone, over a key already read (free)
    const key = read("key.json", { photos: {} });
    for (const p of todo) {
      const tidy = tidySeams(key.photos[p.stem].wines, layouts.photos[p.stem]);
      for (const line of tidy.log) console.log(line);
      key.photos[p.stem].wines = number(p.stem, tidy.wines);
    }
    write("key.json", key);
    console.log(`key: ${Object.values(key.photos).reduce((s, p) => s + p.wines.length, 0)} wines`);
  } else if (stage === "crops") {
    let n = 0;
    for (const p of todo) for (const c of planCrops(layouts.photos[p.stem])) {
      if (c.kind === "floor") { cut(p, c.box, join(cropDir, `${p.stem}-whole.jpg`)); cut(p, c.band, join(cropDir, `${p.stem}-band.jpg`)); }
      else { const size = cut(p, c.box, cropPath(p, c)); console.log(`${p.stem} row ${c.row}${c.col ? ` ${c.col}` : ""} (${c.kind}): y ${c.box[1].toFixed(3)}–${c.box[3].toFixed(3)}, sent at ${size.join("x")}`); }
      n++;
    }
    console.log(`${n} crops in ${cropDir}`);
  } else {
    const key = read("key.json", { photos: {} });
    await pool(todo, 2, async (p) => {
      const L = layouts.photos[p.stem];
      const r = await keyPhoto(p, L);
      (calls.photos[p.stem] ||= []).push(...slim(r.calls));
      key.photos[p.stem] = { layout: L.layout, rails: L.rails.map((x) => (x.yLeft + x.yRight) / 2), signs: L.signs, wines: r.wines };
      key.model = MODEL;
      write("key.json", key);
      write("key-calls.json", calls);
      console.log(`${p.stem}: ${r.wines.length} wines (${r.raw} read), ${r.wines.filter((w) => w.price != null).length} priced, ${r.wines.filter((w) => w.was_price != null).length} on sale, ${r.wines.filter((w) => w.item_code).length} codes, $${r.calls.reduce((s, c) => s + c.cost, 0).toFixed(3)}${r.complete ? "" : " — INCOMPLETE"}`);
    });
    console.log(`key: ${Object.values(key.photos).reduce((s, p) => s + p.wines.length, 0)} wines over ${Object.keys(key.photos).length} photos`);
  }
}
console.log(`key cost so far: $${spent(calls).toFixed(2)}`);
