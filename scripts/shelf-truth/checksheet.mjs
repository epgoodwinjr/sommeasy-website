// The check sheet: each photo beside its answer-key rows, for a person to
// mark right / wrong (with the fix) / not on the shelf, and to add the wines
// the key missed. "Save corrections" downloads a JSON that score.mjs reads.
//
//   node scripts/shelf-truth/checksheet.mjs <work-dir> <photo-dir> <out.html> <name> [first stems, comma-separated]
//
// <name> is the run's neutral name (grocery-1, state-store-1): it keeps one
// run's marks apart from another's in the browser and names the download.
//
// The page is local: it shows the original photos by a relative path from
// <out.html>, keeps work in progress in the browser's localStorage, and
// sends nothing anywhere.

import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const [work, photoDir, outFile, name, firstArg] = process.argv.slice(2);
if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(name || "")) { console.error("usage: node checksheet.mjs <work-dir> <photo-dir> <out.html> <name, e.g. state-store-1> [first]"); process.exit(1); }
const key = JSON.parse(readFileSync(join(work, "key.json"), "utf8"));
const first = (firstArg || "").split(",").filter(Boolean);
const files = readdirSync(photoDir);
const stems = Object.keys(key.photos).sort((a, b) => {
  const fa = first.findIndex((f) => a.includes(f)), fb = first.findIndex((f) => b.includes(f));
  return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb) || a.localeCompare(b);
});
const photos = stems.map((stem) => {
  const file = files.find((f) => f.startsWith(stem + "."));
  const p = key.photos[stem];
  return {
    stem, asked: first.some((f) => stem.includes(f)),
    src: relative(dirname(outFile), join(photoDir, file)).split("/").map(encodeURIComponent).join("/"),
    rails: p.rails, floor: p.layout === "floor_display",
    wines: p.wines.map((w) => ({
      id: w.id, row: w.row, x: w.x, y: w.y ?? null, code: w.item_code || null, quoted: w.quoted_price ?? null, name: w.name, tag: w.tag_text, price: w.price, unit: w.unit_price_text || (w.unit_price != null ? `$${w.unit_price}` : null),
      labels: w.labels.map((l) => `${l.text}${l.kind === "sale" ? " (sale)" : ""}`).join(", "),
      sale: w.was_price != null ? `was $${w.was_price}` : null, size: w.size, section: w.section, facings: w.facings,
      confidence: w.confidence, note: w.note,
    })),
  };
});

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shelf check sheet</title>
<style>
:root { --green:#1f3d2b; --burgundy:#6e1f2c; --sage:#8a9a7b; --cream:#f7f2e8; --ink:#1d1d1b; }
* { box-sizing:border-box; }
body { margin:0; font:15px/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color:var(--ink); background:var(--cream); }
header { position:sticky; top:0; z-index:5; background:var(--green); color:var(--cream); padding:12px 20px; display:flex; gap:16px; align-items:center; flex-wrap:wrap; }
header h1 { font:600 19px Georgia, serif; margin:0; flex:1; }
header button { font:600 15px inherit; padding:9px 16px; border:0; border-radius:6px; background:var(--cream); color:var(--green); cursor:pointer; }
header .count { font-size:13px; opacity:.85; }
.intro { padding:14px 20px; max-width:1100px; }
.intro p { margin:4px 0; }
section.photo { display:grid; grid-template-columns:minmax(320px, 44%) 1fr; gap:20px; padding:20px; border-top:1px solid #d8d0c0; }
.pic { position:sticky; top:64px; align-self:start; }
.pic .frame { position:relative; }
.pic img { width:100%; display:block; border-radius:4px; }
.pic .dot { position:absolute; width:26px; height:26px; margin:-13px 0 0 -13px; border:3px solid #ffd400; border-radius:50%; box-shadow:0 0 0 2px #000; display:none; pointer-events:none; }
.pic .zoom { position:absolute; inset:0; }
.pic p { font-size:13px; margin:6px 0 0; }
h2 { font:600 18px Georgia, serif; margin:0 0 4px; }
h2 .tag { font:600 12px -apple-system, sans-serif; background:var(--burgundy); color:#fff; padding:2px 8px; border-radius:10px; margin-left:8px; vertical-align:middle; }
.row { background:#fff; border:1px solid #e2dbcd; border-radius:6px; padding:10px 12px; margin:8px 0; }
.row.right { border-left:5px solid #2e7d32; } .row.wrong { border-left:5px solid #c77700; } .row.gone { border-left:5px solid var(--burgundy); opacity:.7; }
.row .top { display:flex; gap:10px; align-items:baseline; flex-wrap:wrap; }
.row .name { font-weight:600; flex:1; min-width:200px; }
.row .price { font:600 16px Georgia, serif; }
.meta { font-size:13px; color:#555; margin-top:3px; }
.meta b { color:#333; font-weight:600; }
.conf-low { color:var(--burgundy); font-weight:600; } .conf-medium { color:#9a6b00; }
.marks { display:flex; gap:6px; margin-top:8px; flex-wrap:wrap; }
.marks button { font:14px inherit; padding:7px 12px; min-height:36px; border:1px solid #bbb; background:#fafafa; border-radius:5px; cursor:pointer; }
.marks button.on[data-m=right] { background:#2e7d32; color:#fff; border-color:#2e7d32; }
.marks button.on[data-m=wrong] { background:#c77700; color:#fff; border-color:#c77700; }
.marks button.on[data-m=gone] { background:var(--burgundy); color:#fff; border-color:var(--burgundy); }
.fix { display:none; grid-template-columns:repeat(4, 1fr); gap:6px; margin-top:8px; }
.row.wrong .fix, .row.added .fix { display:grid; }
.fix input { font:16px inherit; padding:6px 8px; border:1px solid #bbb; border-radius:4px; width:100%; }
.fix .wide { grid-column:1 / -1; }
.add { font:14px inherit; padding:8px 14px; border:1px dashed var(--green); background:transparent; color:var(--green); border-radius:5px; cursor:pointer; margin-top:6px; }
.row.added { border-left:5px solid #1565c0; }
@media (max-width:800px) { section.photo { grid-template-columns:1fr; } .pic { position:static; } }
</style></head>
<body>
<header><h1>Shelf check sheet — answer key</h1><span class="count" id="count"></span><button id="save">Save corrections</button></header>
<div class="intro">
<p>Each photo sits beside the wines the answer key read from it. Hover or tap a wine to ring where its tag is. Mark every row:</p>
<p><b>Right</b> — name, price, regular price, quoted price and item code all match the tags. <b>Wrong</b> — fix what's off in the boxes (leave a box empty to keep the key's value; type <b>none</b> when there should be no value). <b>Not on shelf</b> — the key invented it, or it's a duplicate. Then <b>Add a wine the key missed</b> for any tag it skipped.</p>
<p>The two photos asked for come first. Your marks are kept in this browser as you go; <b>Save corrections</b> downloads them as one file. Click a photo to open it full size.</p>
</div>
<main id="main"></main>
<script>
const PHOTOS = ${JSON.stringify(photos)};
const NAME = ${JSON.stringify(name)};
const STORE = "shelf-truth-checksheet-" + NAME;
const state = JSON.parse(localStorage.getItem(STORE) || '{"marks":{},"fixes":{},"added":{}}');
const persist = () => { localStorage.setItem(STORE, JSON.stringify(state)); count(); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
const money = (v) => v == null ? "<span class=conf-low>no price</span>" : "$" + Number(v).toFixed(2);
function count() {
  const asked = PHOTOS.filter((p) => p.asked).flatMap((p) => p.wines);
  const done = asked.filter((w) => state.marks[w.id]).length;
  document.getElementById("count").textContent = done + " of " + asked.length + " rows marked on the asked photos";
}
// The prices and the code a tag can carry beside the price you pay
const extra = (k, v) => [["was", "Regular price (on sale)"], ["quoted", "Quoted at"], ["code", "Item code"]]
  .map(([f, label]) => '<input data-' + k + '="' + f + '" placeholder="' + label + '" value="' + esc(v[f]) + '">').join("");
function rowHtml(p, w) {
  const m = state.marks[w.id] || "", f = state.fixes[w.id] || {};
  return '<div class="row ' + m + '" data-id="' + w.id + '" data-x="' + w.x + '" data-y="' + (w.y ?? p.rails[w.row - 1] ?? 0.97) + '">' +
    '<div class="top"><span class="name">' + esc(w.name) + '</span><span class="price">' + money(w.price) + '</span></div>' +
    (w.sale || w.quoted != null || w.code ? '<div class="meta">' + [w.sale && 'on sale, <b>' + esc(w.sale) + '</b>', w.quoted != null && 'quoted at <b>$' + w.quoted + '</b>', w.code && 'code <b>' + esc(w.code) + '</b>'].filter(Boolean).join(' · ') + '</div>' : '') +
    '<div class="meta">' + (p.floor ? 'floor display' : 'row ' + w.row) + ' · ' + w.facings + ' facing' + (w.facings === 1 ? "" : "s") +
    (w.unit ? ' · unit <b>' + esc(w.unit) + '</b>' : '') + (w.labels ? ' · <b>' + esc(w.labels) + '</b>' : '') +
    (w.size ? ' · ' + esc(w.size) : '') + (w.section ? ' · sign ' + esc(w.section) : '') +
    ' · <span class="conf-' + w.confidence + '">' + w.confidence + '</span></div>' +
    (w.tag ? '<div class="meta">tag: ' + esc(w.tag) + '</div>' : '') + (w.note ? '<div class="meta">note: ' + esc(w.note) + '</div>' : '') +
    '<div class="marks"><button data-m="right" class="' + (m === "right" ? "on" : "") + '">Right</button><button data-m="wrong" class="' + (m === "wrong" ? "on" : "") + '">Wrong</button><button data-m="gone" class="' + (m === "gone" ? "on" : "") + '">Not on shelf</button></div>' +
    '<div class="fix"><input class="wide" data-f="name" placeholder="Name as the tag/label shows it" value="' + esc(f.name) + '"><input data-f="price" inputmode="decimal" placeholder="Price" value="' + esc(f.price) + '"><input data-f="unit" placeholder="Unit price" value="' + esc(f.unit) + '">' + extra('f', f) + '<input class="wide" data-f="labels" placeholder="Labels, comma-separated (e.g. Premium Collection)" value="' + esc(f.labels) + '"><input class="wide" data-f="note" placeholder="Note" value="' + esc(f.note) + '"></div></div>';
}
function addedHtml(stem, a, i) {
  return '<div class="row added" data-stem="' + stem + '" data-i="' + i + '"><div class="top"><span class="name">A wine the key missed</span></div>' +
    '<div class="fix"><input class="wide" data-a="name" placeholder="Name as the tag/label shows it" value="' + esc(a.name) + '"><input data-a="price" inputmode="decimal" placeholder="Price" value="' + esc(a.price) + '"><input data-a="unit" placeholder="Unit price" value="' + esc(a.unit) + '">' + extra('a', a) + '<input class="wide" data-a="labels" placeholder="Labels, comma-separated" value="' + esc(a.labels) + '"><input class="wide" data-a="note" placeholder="Where it is (row, left to right)" value="' + esc(a.note) + '"></div></div>';
}
function render() {
  document.getElementById("main").innerHTML = PHOTOS.map((p) =>
    '<section class="photo" id="' + p.stem + '"><div class="pic"><div class="frame"><a class="zoom" href="' + p.src + '" target="_blank"></a><img src="' + p.src + '" alt="' + p.stem + '"><div class="dot"></div></div><p>' + p.stem + ' — ' + p.wines.length + ' wines in the key</p></div>' +
    '<div><h2>' + p.stem + (p.asked ? '<span class="tag">please check</span>' : '') + '</h2>' +
    p.wines.map((w) => rowHtml(p, w)).join("") +
    (state.added[p.stem] || []).map((a, i) => addedHtml(p.stem, a, i)).join("") +
    '<button class="add" data-stem="' + p.stem + '">+ Add a wine the key missed</button></div></section>').join("");
  count();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".marks button");
  if (b) {
    const row = b.closest(".row"), id = row.dataset.id, m = b.dataset.m;
    state.marks[id] = state.marks[id] === m ? "" : m;
    row.className = "row " + state.marks[id];
    row.querySelectorAll(".marks button").forEach((x) => x.classList.toggle("on", x.dataset.m === state.marks[id]));
    persist(); return;
  }
  const add = e.target.closest(".add");
  if (add) { (state.added[add.dataset.stem] ||= []).push({}); persist(); render(); document.querySelector('[data-stem="' + add.dataset.stem + '"][data-i="' + (state.added[add.dataset.stem].length - 1) + '"] input').focus(); }
});
document.addEventListener("input", (e) => {
  const t = e.target, row = t.closest(".row");
  if (t.dataset.f) { (state.fixes[row.dataset.id] ||= {})[t.dataset.f] = t.value; persist(); }
  if (t.dataset.a) { state.added[row.dataset.stem][row.dataset.i][t.dataset.a] = t.value; persist(); }
});
const ring = (row, show) => {
  const dot = row.closest("section").querySelector(".dot");
  if (!dot || !row.dataset.id) return;
  dot.style.display = show ? "block" : "none";
  dot.style.left = (Number(row.dataset.x) * 100) + "%"; dot.style.top = (Number(row.dataset.y) * 100) + "%";
};
document.addEventListener("mouseover", (e) => { const r = e.target.closest(".row"); if (r) ring(r, true); });
document.addEventListener("mouseout", (e) => { const r = e.target.closest(".row"); if (r) ring(r, false); });
document.addEventListener("focusin", (e) => { const r = e.target.closest(".row"); if (r) ring(r, true); });
document.getElementById("save").addEventListener("click", () => {
  const out = { sheet: NAME, savedAt: new Date().toISOString(), marks: state.marks, fixes: state.fixes, added: state.added };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
  a.download = "shelf-truth-corrections-" + NAME + ".json"; a.click();
});
render();
</script></body></html>
`;
writeFileSync(outFile, html);
console.log(`wrote ${outFile} — ${photos.reduce((s, p) => s + p.wines.length, 0)} rows over ${photos.length} photos`);
