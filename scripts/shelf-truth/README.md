# shelf-truth

Can Sommeasy read a real store shelf? This is the harness that measures it
(S0 of the Shop shelf test plan). Nothing here is run by the unit suites,
Playwright or the build. Only `key.mjs`, `read.mjs` and the paper case touch
the network (api.anthropic.com); nothing here touches Supabase, an account or
`wine_events`. The readout is `docs/shelf-truth-readout.md`.

## Privacy

The photos never enter the repo, and neither does the work folder.
`prepare.py` applies EXIF orientation and strips every byte of metadata
(EXIF, GPS, ICC, XMP) before any image goes near an API, and checks that
nothing survived. `capture.mjs` copies only wine names, prices, tag text and
labels into `captures/<neutral-name>/`, and refuses to write if anything shaped
like a date, a street address or an email made it into the copy. Name a store
run neutrally (`grocery-1`, `state-store-1`).

## The pieces

| file | what it does | cost |
|---|---|---|
| `prepare.py <photo-dir> <work-dir>` | Clean copies of the photos (orientation applied, metadata gone) in `<work-dir>/clean/`, and `photos.json` with their sizes | free |
| `key.mjs <work-dir> [only]` | The answer key: claude-opus-5-5 maps each photo's price rails and section signs, then reads it a shelf row at a time at full resolution (~15% overlap), and the rows are merged | ~$0.25–0.40 a photo |
| `checksheet.mjs <work-dir> <photo-dir> <out.html> [first]` | A local page: each photo beside its key rows, marks (right / wrong + fix / not on shelf), "add a wine the key missed", and **Save corrections** (a JSON download) | free |
| `compress-a1.mjs <work-dir>` | A1's images, made by MatchList.js's own `compressImage` (read out of the source) in headless Chromium | free |
| `read.mjs <work-dir> <A1\|A2\|A3> [only]` | One setup's reading of every photo — see below | 2–10¢ a photo |
| `brief.mjs` | The shelf brief and its JSON schema (A2, A3) | — |
| `match.mjs` | Name similarity, the merge of overlapping crops, the one-to-one pairing with the key | — |
| `score.mjs <work-dir> [corrections.json]` | Scores every setup against the key (corrected, when a corrections file is given) per photo, by photo size and in total; writes `scores.json` and prints the tables | free |
| `misses.mjs <work-dir> <setup>` | Sorts every key wine without a right price into one cause (tag not in the photo, unreadable, not read, paired with the wrong wine, left blank, misread), by photo size; writes `misses-<setup>.json` | free |
| `capture.mjs <work-dir> <name>` | Copies key, readings, scores and misses into `captures/<name>/` | free |
| `img.py`, `lib.mjs` | Crops and resizes (Pillow); the client, price table, vision-size math and call wrapper | — |

### The setups

- **A1** — today's scanner as production runs it: 1,200px at JPEG quality 0.7
  through the real `/api/parse-wine-list` POST handler on `CLAUDE_MODEL`
  (alias loader, `E2E_DISABLE_RATE_LIMIT=1`), whatever it returns.
- **A2** — the shelf brief on `CLAUDE_MODEL`, the photo cut into a top and a
  bottom half overlapping by 15% of its height, each at the most the standard
  tier sees (≤1,568px and ≤1,568 visual tokens), both sent at once.
- **A3** — the shelf brief on `claude-sonnet-5-5` (the high-resolution tier:
  ≤2,576px, ≤4,784 visual tokens), the whole photo, thinking off
  (`between_tools`).

## A run, start to finish

```bash
W=/path/to/private/work/state-store-1
```

```bash
python3 -I scripts/shelf-truth/prepare.py "/path/to/photos" $W
```

```bash
node scripts/shelf-truth/key.mjs $W
```

```bash
node scripts/shelf-truth/checksheet.mjs $W "/path/to/photos" "/path/to/Check Sheet.html" 5608,5612
```

```bash
node scripts/shelf-truth/compress-a1.mjs $W && node scripts/shelf-truth/read.mjs $W A1
```

```bash
node scripts/shelf-truth/read.mjs $W A2 && node scripts/shelf-truth/read.mjs $W A3
```

```bash
node scripts/shelf-truth/score.mjs $W ~/Downloads/shelf-truth-corrections-grocery-1.json
```

```bash
node scripts/shelf-truth/misses.mjs $W A3
```

```bash
node scripts/shelf-truth/capture.mjs $W state-store-1
```

Keep `<work-dir>` outside the repo (a scratch folder): it holds the clean
photos and every crop.

## How a reading is scored

- A reading's verbatim repeats (A1 lists one entry per bottle) are folded into
  one wine; A2's halves are merged where both say the same wine.
- Each key wine is paired with at most one reading wine: at least half the
  shorter name's distinctive words in common, or a third of them and the same
  price. Producer words count; "Château", "Domaine", years, "red", "wine" don't.
- **found** = key wines paired; **extra** = reading wines with no key wine
  (invented, or read too wrongly to pair). **right / wrong / missing price**
  against the key's bottle price, to the cent. **unit as price** = the reading
  gave the tag's per-ounce price as the bottle price. **labels** and
  **sections** = the key's store labels and section signs the reading also
  reported. **engine knows** = reading wines where the real match engine
  (`entriesFromVision` → `matchWinesAgainstDNA` with an empty palate) finds a
  producer, region, grape or country.
- The pass bar (Ed's): on the best setup, at least 80% of answer-key wines with
  the right price, and at most 45 seconds a photo.
