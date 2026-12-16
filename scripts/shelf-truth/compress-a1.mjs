// A1's images, made exactly as production makes them: MatchList.js's own
// compressImage — its source read out of the file, not copied — run in
// headless Chromium (Playwright, already a dev dependency) on each clean
// photo, with the same over-2MB fallback (1024px, quality 0.6).
//
//   node scripts/shelf-truth/compress-a1.mjs <work-dir>
//
// Writes <work-dir>/a1/<stem>.jpg. Nothing touches the network.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const REPO = new URL("../../", import.meta.url);
const [work] = process.argv.slice(2);
const { photos } = JSON.parse(readFileSync(join(work, "photos.json"), "utf8"));
mkdirSync(join(work, "a1"), { recursive: true });

const page_src = readFileSync(new URL("src/app/recommend/MatchList.js", REPO), "utf8");
const m = page_src.match(/function compressImage\([\s\S]*?\n}\n/);
if (!m) throw new Error("compressImage not found in MatchList.js");
const compressSource = m[0];

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<html><body></body></html>");
await page.addScriptTag({ content: `${compressSource}\nwindow.compressImage = compressImage;` });

for (const p of photos) {
  const data = readFileSync(join(work, "clean", `${p.stem}.jpg`)).toString("base64");
  const out = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], "photo.jpg", { type: "image/jpeg" });
    let blob = await window.compressImage(file);
    let fallback = false;
    if (blob.size > 2 * 1024 * 1024) { blob = await window.compressImage(file, 1024, 0.6); fallback = true; }
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = ""; for (const b of buf) s += String.fromCharCode(b);
    const bmp = await createImageBitmap(blob);
    return { b64: btoa(s), w: bmp.width, h: bmp.height, fallback };
  }, data);
  writeFileSync(join(work, "a1", `${p.stem}.jpg`), Buffer.from(out.b64, "base64"));
  console.log(`${p.stem}: ${p.width}x${p.height} → ${out.w}x${out.h}${out.fallback ? " (2MB fallback)" : ""}, ${Math.round(Buffer.from(out.b64, "base64").length / 1024)}KB`);
}
await browser.close();
