# SERP Reader

A local Chrome extension that reads the Google results page **you already have
open** and stores it. No API, no server, no keys, no cost.

It does not search by itself. You open a URL, or press **Next** on a queue you
loaded, Google renders it, and the extension reads the DOM that is already on
screen. That distinction is the whole design: everything downstream — storage,
exports, history — is built on a page a person deliberately opened.

---

## Install

```bash
npm install
npm run build
```

Then in Chrome:

1. `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. **Load unpacked** → select the **`dist/`** folder (not the project root)

`npm run watch` rebuilds on save; press the reload icon on the extension card to
pick changes up.

### Incognito

Chrome disables extensions in Incognito by default.

`chrome://extensions` → **Details** on SERP Reader → turn on **Allow in
Incognito**.

Captures made in Incognito are saved to the same local database as normal ones.
The extension does nothing to work around Incognito restrictions, and if Chrome
declines to run it there, it does not run.

---

## Using it

1. Build your Google URL yourself. The location parameters matter:

   ```
   https://www.google.com/search?q=YOUR+KEYWORD&gl=us&hl=en&pws=0&num=20
   ```

   `gl` country · `hl` language · `pws=0` no personalisation · `num` results

2. Open it (Incognito if you want a clean read).
3. Press **Collect** — either the floating panel on the page or the toolbar popup.
4. Next keyword.

Both buttons run the same code, with the two choices in the popup ("Expand PAA
answers", on by default, and "Keep raw HTML snapshot"), which are remembered.
The floating panel is draggable and remembers where you put it.

### A queue of searches

For a batch, load the list once and press one button per search:

1. Toolbar popup → **Load a queue** → paste one line per search: a Google
   search URL, as the research `queues/*.txt` files hold them, or a keyword,
   which is searched as `…/search?q=KEYWORD&gl=us&hl=en&pws=0&num=20`.
2. **Open next search** in the popup, or **Next** on the floating panel.
3. The page that opens captures itself: it waits for the results column to
   stop changing (an AI Overview streams in after load) and for Google's
   "Thinking" line in the overview to go (up to 30 s), opens the People Also
   Ask questions one at a time if "Expand PAA" is on, and saves. The panel says
   what it is doing, then shows the next search.
4. Press **Next** again. Nothing opens until you do.

A search that finds no organic results is marked failed, and so is one whose
overview Google had not finished after 30 s (saved with the status `writing`,
"overview still loading" on the panel); **Retry failed** puts failed and
skipped ones back. Collecting a queued search by hand ticks it off
too. Only a page opened from the queue in the last three minutes captures
itself, so reloading it, or visiting the same search later, does not.

---

## What it collects

| | Detail |
| --- | --- |
| **Organic results** | Up to 25. Position, title, URL, domain, displayed URL, snippet, favicon, sitelinks |
| **Ads** | Captured separately, never given an organic position |
| **People Also Ask** | Question, answer if rendered, source URL and domain, order, whether it was expanded |
| **AI Overview** | Heading, text, bullets, and **cited sources in order** (one per source card, with its domain and the site name it shows), and a `status` saying what filled the slot: `rendered`, `ai_mode_reply`, `unavailable`, or `writing` when Google was still writing it (parser 1.4.2; capture that search again) |
| **Featured snippet** | Text and source |
| **Related searches** | And "people also search for" |
| **SERP features** | 18 detected: AI Overview, featured snippet, PAA, local pack, hotel box, video, news, top stories, images, shopping, discussions, Twitter/X, Reddit, knowledge panel, related searches, people also search for, sitelinks, ads |
| **Metadata** | Query, Google domain, `gl`, `hl`, `uule`, `num`, `pws`, device, timestamp, counts |
| **Raw HTML** | A trimmed snapshot of the results column, so a future parser can re-read this capture. Up to 10 MB (1.5 MB before parser 1.4.1, which pages with opened PAA answers passed); a longer one is cut, ends with a `<!-- truncated at N bytes -->` marker, and the capture's warnings and the panel say so |

**AI Overview citations are the point** for GEO work. "Which domains does Google
quote when answering this" is not available from any keyword tool, and it
exports as its own CSV.

---

## Exports

**Export all** writes five files:

```
serps-YYYY-MM-DD.json            everything, raw HTML snapshots included
organic_results-YYYY-MM-DD.csv   one row per result
paa-YYYY-MM-DD.csv               one row per question
ai_citations-YYYY-MM-DD.csv      one row per cited source, site_name last
serp_features-YYYY-MM-DD.csv     one row per SERP
```

Separate files on purpose. One CSV mixing organic rows and PAA rows means every
consumer must filter by a type column before it can do arithmetic — and the
first person to open it in a spreadsheet averages across both without noticing.

Examples of each are in `examples/`.

### Re-reading an export

A parser fix reaches captures already exported without searching again, as
long as they kept their snapshot (`rawHtml`):

```bash
npm run reparse -- path/to/serps-2026-10-15.json    # writes serps-2026-10-15.reparsed.json beside it
```

Every capture with a snapshot is read again by today's parser; one without is
copied as it was and counted, and so is one whose snapshot was cut, because
reading the first part of a page again would replace what the live page gave
with less of it. A re-read keeps the capture's `id`,
`collectedAt` and `metadata` (the language and device came from the live page,
which a snapshot of the results column cannot say again), takes the counts,
features and everything else from the re-read, and carries
`diagnostics.parserVersion` and the envelope's `parserVersion` at today's
version. It prints what moved per capture (`ai rendered->ai_mode_reply,
sources 2->19`).

A re-read leaves the snapshot in the original and says where it is:
`snapshotIn` is the original's file name, in place of `rawHtml`. The next run
re-reads the original anyway, so a copy would only be weight: 110 MB against
4.3 MB on 164 captures.

The original is never written: the snapshots in it are the one thing that
cannot be collected again. Several files, or a glob, can go in one run, and a
`.reparsed.json` among them is skipped, so the original is what gets re-read.
The research tooling reads the `.reparsed.json` in place of its original, by
capture id.

---

## Architecture

```
src/
  parser/        pure functions: DOM in, data out. No chrome.* here.
    selectors.ts   EVERY Google selector, in one file
    organic.ts     result extraction and the validation that defines "organic"
    paa.ts         People Also Ask, plus the optional expand pass
    aiOverview.ts  AI Overview text and citations
    serpFeatures.ts feature detection, featured snippet
    relatedSearches.ts
    metadata.ts    query and location parameters from the URL
    utils.ts       selector fallbacks, URL cleaning, de-duplication
    index.ts       orchestrator; wraps every sub-parser so one failure is local
  content/       runs on the SERP: reads the page, mounts the floating button,
                 captures a page the queue opened once it settles
  queue/         the search queue: the list (queue.ts) and its state and the
                 remembered settings in chrome.storage (store.ts)
  background/    service worker — the ONLY thing that writes storage
  storage/       IndexedDB, and the export builders
  popup/ history/ UI
```

Three decisions worth knowing:

**Storage lives in the service worker.** A content script runs in `google.com`'s
origin, so its IndexedDB would belong to Google — captures would scatter across
whichever Google domain was open and vanish when site data is cleared. The
content script parses and hands the record over; the worker stores it.
Export is the one reader outside the worker: the history page and popup are
extension pages, so they open the same database and read it one record at a
time. A whole batch sent as one message stops at Chrome's 64 MiB per-message
cap, and a 50-search batch with snapshots is past it.

**Every selector is in `selectors.ts`.** Google reshuffles class names without
notice. When extraction breaks, that is the only file to edit.

**Every sub-parser is wrapped.** A feature Google restyled should cost that
feature and nothing else. A thrown selector must not lose twenty organic results
that parsed correctly a millisecond earlier — failures land in
`diagnostics.warnings` and the rest of the capture survives.

---

## What counts as an organic result

Grabbing every `<a>` produces a few hundred links, most of them navigation,
filters, ads, PAA sources and carousel items. The positions that come out of
that are fiction, and fiction is worse than a short list — a rank you cannot
trust is one you re-check by hand, which is the job this tool exists to remove.

The pipeline: candidate blocks → a link with a heading → reject sponsored →
reject anything inside a non-organic container → de-duplicate by canonical URL →
**only then** assign positions 1..n.

If 17 results survive, you get 17. Nothing is padded.

---

## Diagnostics

Every capture records what the parser saw, and the popup shows it after a
collect:

```
Containers detected: 31
Valid organic results: 23
PAA detected: 4
AI Overview: detected
Local pack: not detected
Parser: 1.0.0  (46ms)

Rejected:
  5 × sponsored
  2 × duplicate url
  1 × inside a non-organic container
```

This is the difference between *"this SERP had 17 results"* and *"Google changed
something"*. If `Containers detected` is healthy but `Valid organic` is zero,
the selectors still match but the validation is rejecting everything. If both
are zero, `selectors.ts` needs updating.

---

## Tests

```bash
npm test        # builds the parser bundle, then runs node --test
npm run typecheck
```

19 tests covering position assignment after filtering, ad and PAA exclusion, the
25 cap, de-duplication, missing snippets, sitelinks, AI Overview citations,
local pack, empty pages, metadata, and CSV quoting.

**What the tests prove, and what they do not.** The fixtures are synthetic,
written from `selectors.ts`. They are not captured from Google, because fetching
a SERP programmatically is the automated searching this project refuses to do,
and a stale copy of Google's markup would be worse than none.

So they prove the *logic* — that an ad never takes an organic position, that
duplicates collapse, that a missing feature does not throw. They do **not**
prove the selectors match today's Google. Only a real capture shows that, which
is what diagnostics are for.

One test found a real bug: ads live in `#tads`, a sibling *above* `#search`, so
scanning from `#rso` never saw them. Organic stayed correct by accident while
the ad list came back empty on a page full of ads.

**When you have a real capture, keep it.** Save its `rawHtml` into
`test/fixtures/` and point a test at it. That is the fixture worth having, and
it can only come from a page a person opened.

---

## Known limitations

- **Selectors will break.** Google ships layout changes constantly. Diagnostics
  tell you when; `selectors.ts` is where you fix it.
- **An AI Mode reply is not an AI Overview.** Google draws both with the same
  component. `present` is true only for `status: "rendered"`; an AI Mode reply
  in the slot keeps its text and sources under `status: "ai_mode_reply"` and
  stays out of `ai_citations.csv`. A reply is recognised by the slot having no
  "AI Overview" label, or by Google's "An AI Overview is not available" line
  being shown. That line ships hidden (inline `display:none`) on nearly every
  SERP, so as text it means nothing: 63 prokopi.in captures of 2026-10-15 read
  as replies that way and were overviews.
- **Citations are the source cards.** Google's AI Mode component labels its
  chips with site names ("Microsoft Learn"), so the sources are its cards: one
  per card, the domain read from the card's favicon request or the slot's own
  record for the card's link, never from the name. `li.Ioqnib` from 2026-10,
  `li.Ioqnib`'s predecessor `li.h7wxwc` in 2026-09 (parser 1.3.0), and a strip
  of preview cards with no list around them. Only a slot with no cards at all
  reads the chips, which list the domains cited inline and catch words in the
  prose (`Schema.org markup`). Counts are not comparable with readings before
  1.3.0: elivateseo.com's 2026-09 captures went from 480 sources to 797, with
  every chip domain kept but a prose `schema.org` and one from People Also Ask.
- **An AI answer inside People Also Ask is not the overview.** An expanded PAA
  answer can be drawn by the same component, and it can be longer than the
  overview; "entities in seo" was read from one until parser 1.3.0.
- **AI Overview must be visible.** If it is still streaming or collapsed behind
  "Show more", you get what is rendered. Nothing is guessed at.
- **PAA answers are lazy.** Google ships questions and fetches answers on click.
  Without "Expand PAA" you get questions with `expanded: false` — which says the
  answer was never rendered, not that it was empty. The answer renders beside
  the question, in the region its toggle names in `aria-controls`, and today it
  is an AI Mode answer whose source is its first source card (parser 1.4.0;
  before that no answer was read, and 21 already-rendered ones in the stored
  captures were missed). Until 2026-11-03 only the popup's Collect ran the
  expand pass, and only with the box ticked; the panel and the queue now
  follow the same remembered setting. Opening questions makes Google add more
  below them, so an expanded capture holds more questions than a plain one.
- **`num=20` is a request, not a promise.** Google frequently returns fewer.
- **Position is what was rendered for you**, at your location, at that moment.
  It is a capture, not a rank tracker.
- **Country coverage.** The manifest lists ~27 Google domains. For others, add
  the match pattern to `manifest.json` and rebuild.
- **Infinite scroll / "More results"** is not followed. What is loaded is what
  is read.

---

## What this deliberately does not do

No CAPTCHA solving, no proxy or IP rotation, no fingerprint spoofing, no
automated searching, no Google account interaction, no stealth scraping. The
queue opens one search per click, from your list; a keyword becomes the same
URL you would have typed, and no query is ever invented.

It reads a page you opened, when you press a button. That is the entire scope,
and the architecture has no seam where any of the above could be added quietly.

---

## Later

The data model is additive and the parser is modular, so these fit without a
rewrite: Bing SERPs (a sibling of `parser/`), keyword queues, rank tracking over
repeat captures, domain frequency across a corpus, SERP similarity clustering,
and AI Overview citation analysis — which the `ai_citations.csv` export is
already shaped for.
