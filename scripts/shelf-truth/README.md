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
labels into `captures/<neutral-name>/`. It cuts sale dates out of tag text,
labels and notes, then tests every string it is about to write and refuses the
whole copy if one holds a date, a street address, an email, a small number that
could be a tag's corner number (some chains print one that may identify the
store), or any line of `<work-dir>/never-capture.txt`. Put what you must not
publish in that file, one item a line; it stays in the work folder. A refusal
names the place, never the value. Name a store run neutrally (`grocery-1`,
`state-store-1`).

## The pieces

| file | what it does | cost |
|---|---|---|
| `prepare.py <photo-dir> <work-dir>` | Clean copies of the photos (orientation applied, metadata gone) in `<work-dir>/clean/`, and `photos.json` with their sizes | free |
| `key.mjs <work-dir> <layout\|crops\|rows\|tidy> [only]` | The answer key, in stages. **layout**: claude-opus-5-5 says whether each photo is shelves or a floor display and maps its price rails, how far the tags hang below them, its price signs and its section signs. **crops**: the row crops alone, free, to check by eye before paying for the rest. **rows**: reads each row at full resolution (a wide photo's rows in two overlapping halves), or a floor display as one picture plus its band of signs, then merges by item code and name. A last step (also `tidy`, alone and free) joins what the cut between two halves read apart, and prints each change: read that list, a wrong join hides a wine | ~$0.03 a photo, free, ~$0.10–0.50 a photo |
| `checksheet.mjs <work-dir> <photo-dir> <out.html> <name> [first]` | A local page: each photo beside its key rows, marks (right / wrong + fix / not on shelf), "add a wine the key missed", and **Save corrections** (downloads `shelf-truth-corrections-<name>.json`). `<name>` is the run's neutral name; `first` lists the photos to show first | free |
| `compress-a1.mjs <work-dir>` | A1's images, made by MatchList.js's own `compressImage` (read out of the source) in headless Chromium | free |
| `read.mjs <work-dir> <A1\|A2\|A3\|A3b\|A4> [only]` | One setup's reading of every photo — see below | 2–10¢ a photo |
| `brief.mjs` | The two shelf briefs and their JSON schemas: round one's (A2, A3; never edited) and the state store's (A3b, A4) | — |
| `match.mjs` | Name similarity, the merge of overlapping crops, the one-to-one pairing with the key | — |
| `score.mjs <work-dir> [corrections.json] [spot-fixes.json]` | Scores every setup against the key (corrected, when a corrections file is given) per photo, by photo size, by layout and in total; writes `scores.json` and prints the tables | free |
| `misses.mjs <work-dir> <setup>` | Sorts every key wine without a right price into one cause (tag not in the photo, unreadable, not read, regular price taken, quoted price taken, paired with the wrong wine, left blank, misread), by photo size and layout; writes `misses-<setup>.json` | free |
| `repeats.mjs <work-dir>` | Wines that stand in more than one photo: right in the closest view, right in the widest, right on the floor display and on the shelf; writes `repeats.json` | free |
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
- **A3b** — A3 with the state store's brief: which of a wine's three tags is the
  price, the quoted price kept apart from the regular one, item codes, floor
  displays.
- **A4** — A3b's request on `claude-sonnet-5-6`. That model can't turn thinking
  off, so it runs at effort `low`, the nearest to A3's setting.

## A run, start to finish

```bash
W=/path/to/private/work/state-store-1
```

```bash
python3 -I scripts/shelf-truth/prepare.py "/path/to/photos" $W
```

```bash
node scripts/shelf-truth/key.mjs $W layout && node scripts/shelf-truth/key.mjs $W crops
```

Look at `$W/key-crops/` before going on: every hanging tag should be whole.

```bash
node scripts/shelf-truth/key.mjs $W rows
```

```bash
node scripts/shelf-truth/checksheet.mjs $W "/path/to/photos" "/path/to/Check Sheet.html" state-store-1 5634,5641
```

```bash
node scripts/shelf-truth/read.mjs $W A3 && node scripts/shelf-truth/read.mjs $W A3b && node scripts/shelf-truth/read.mjs $W A4
```

```bash
node scripts/shelf-truth/score.mjs $W ~/Downloads/shelf-truth-corrections-state-store-1.json
```

```bash
node scripts/shelf-truth/misses.mjs $W A3b && node scripts/shelf-truth/repeats.mjs $W
```

```bash
node scripts/shelf-truth/capture.mjs $W state-store-1
```

A1 and A2 (round one only) also need `compress-a1.mjs $W` before `read.mjs $W A1`.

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
- **Sale and quoted prices.** On a wine on sale, `price` is what you pay and
  `was_price` the regular price; both must be right to count. A figure the
  store quotes from elsewhere ("Quoted at $30") is `quoted_price`, never
  `was_price`; the scorer counts each mix-up.
- **Priced with no tag to read** = a price given to a wine whose own price the key
  could not see: borrowed or guessed.
- **Spot fixes** have the corrections file's shape, for a row here and there. Their
  photos are not counted as checked.
- **Item codes** match with leading zeros dropped, so a strip's `000084580` is a
  card's `84580`.
- The pass bar (Ed's): on the best setup, at least 80% of answer-key wines with
  the right price, and at most 45 seconds a photo.
