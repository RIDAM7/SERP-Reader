/**
 * Every Google selector in the project, in one file.
 *
 * Google reshuffles class names without notice, so the rule here is: no
 * selector literal appears anywhere else in the codebase. When extraction
 * breaks — and it will — this is the only file to edit.
 *
 * Each group is an ordered list tried in turn. The obfuscated class names
 * (`MjjYud`, `tF2Cxc`) are the fragile ones and come first because they are
 * precise; the structural fallbacks (`#rso > div`, `div[data-hveid]`) are
 * durable but noisy and come last. Something is better than nothing, and the
 * validation in organic.ts is what stops the noisy fallbacks producing junk.
 */

export const PARSER_VERSION = '1.5.8';

/**
 * Where to scan. First match wins.
 *
 * `#rcnt`, not `#center_col`. Google puts the top ad block (`#tads`) as a
 * sibling *of* `#center_col`, one level up — measured on all three real
 * captures, where `#center_col.contains(#tads)` was false every time. Scanning
 * from `#center_col` therefore sees bottom ads and never top ads: on a
 * "generative engine optimization" SERP carrying six ads it found two.
 *
 * An earlier comment here asserted `#center_col` covered `#tads`. It never did;
 * the claim was assumed rather than measured, and organic results looked right
 * throughout, which is exactly why it survived.
 *
 * Scanning wide and filtering is the right way round here: NON_ORGANIC_CONTAINERS
 * already names every region whose links must not become organic positions, and
 * a container that is missing from that list is a visible bug rather than a
 * silent omission.
 */
export const ROOTS = ['#rcnt', '#center_col', '#rso', '#search', 'div[role="main"]', 'main'];

/** Candidate blocks that might each be one organic result. */
export const RESULT_BLOCKS = [
  // Confirmed against a live google.com/search on 2026-09-05: tF2Cxc = 8
  // result containers, MjjYud = 21 wrappers, div.g = 0 (retired by Google).
  'div.tF2Cxc',
  'div.MjjYud',
  'div.g',
  'div[data-snc]',
  'div[data-hveid][data-ved]',
  '#rso > div',
  // Ads. Their block carries data-hveid but NOT data-ved, so the structural
  // fallback above misses them: on a 'generative engine optimization' capture
  // the page held six ads and the parser returned none. Ads are only usable
  // data because isAdBlock files them separately -- see organic.ts.
  'div[data-text-ad]',
];

/** A result's clickable heading. */
export const RESULT_TITLE = ['h3', 'div[role="heading"][aria-level="3"]', 'a h3'];

/** The anchor wrapping a result heading. Live SERP: `a.zReHs[jsname=UWckNb]`. */
export const RESULT_ANCHOR = ['a.zReHs', 'a[jsname="UWckNb"]', 'a[href]'];

/**
 * The breadcrumb line above a title.
 *
 * Ads have no <cite> at all -- they show the URL in a span[role="text"]. Without
 * that fallback an ad's /goto href resolves to no domain and the block is
 * dropped as 'redirect with no destination domain'. Last in the list, so a real
 * cite always wins where one exists.
 */
export const DISPLAYED_URL = ['cite', 'div.byrV5b cite', 'span.qzEoUe', 'div.TbwUpd', 'span[role="text"]'];

/** Snippet text under a result. */
export const SNIPPET = [
  'div.VwiC3b',
  'div[data-sncf] div',
  'div.IsZvec',
  'div.lEBKkf',
  'div[data-content-feature] span',
];

export const SITELINKS = ['div.usJj9c a', 'div.HiHjCd a', 'table.jmjoTe a'];

export const FAVICON = ['img.XNo5Ab', 'img[data-atf] ', 'span.eqA2re img', 'img.zr758c'];

/** Containers whose links must never count as organic. */
export const NON_ORGANIC_CONTAINERS = [
  '#taw', // ads block, top
  '#bottomads',
  '#tads',
  'div[data-text-ad]',
  'div[aria-label="Ads"]',
  'div[jsname="Cpkphb"]', // people also ask
  'div[data-initq]',
  'div.related-question-pair',
  'div[jscontroller="ogmBcd"]', // PAA container variants
  '#kp-wp-tab-overview', // knowledge panel
  'div.kp-wholepage',
  'div[data-attrid]',
  'g-scrolling-carousel',
  'div.ULSxyf div.EyBRub', // image/video strips
  '#rhs',
  '#botstuff div.oIk2Cb', // related searches block
  'div[data-hveid][data-ved] g-more-link',
];

export const PAA = {
  /*
   * The accordion toggles, not the wrappers.
   *
   * `div.cUnQKe div[jsname]` matched 79 elements on a real capture — nested
   * duplicates, style tags and section labels — and produced a PAA list
   * containing "AI Overview" and "Write Answer-First Content" alongside the
   * actual questions. The four elements carrying `aria-expanded` were exactly
   * the four real questions, with clean text.
   */
  containers: [
    'div.cUnQKe [aria-expanded]',
    '[jsname="Cpkphb"][aria-expanded]',
    'div[jsname="Cpkphb"]',
    'div.related-question-pair',
    'div[data-initq]',
    'div[jscontroller="ogmBcd"] div[data-q]',
  ],
  question: ['div[role="heading"]', 'span.CSkcDe', 'div.iDjcJe', 'div.JlqpRe', ':scope'],
  /*
   * The snippet answers first, then the AI Mode component.
   *
   * Every answer in the stored captures is the second kind: 21 of the 539
   * questions in the 191 captures to 2026-11-02 shipped with an answer already
   * rendered, and all 21 were drawn by the AI Mode component, prose under
   * "AI Mode replied:" in div[data-subtree="aimc"] and source cards beside it,
   * with no wDYxhc or hgKElc anywhere. An unloaded answer's spinner sits in a
   * div.YzCcne with no text, so it never reads as an answer.
   */
  answer: ['div.wDYxhc', 'div[data-attrid] span', 'div.hgKElc', 'div.LGOjhe', 'div[data-subtree="aimc"]', 'div.YzCcne'],
  sourceLink: ['a[href^="http"]', 'div.yuRUbf a', 'div.eKjLze a'],
  /** Clickable element used by the optional expand pass, inside a container that is not itself the toggle. */
  toggle: ['div[role="button"]', 'div[jsname="ibnC6b"]', 'div.related-question-pair > div'],
  /**
   * One question's own wrapper, where its answer renders when the toggle names
   * no region. Never the whole block: div.cUnQKe carries data-initq, and that
   * holds the search, not a question.
   */
  pair: ['div.related-question-pair', '[jsname="Cpkphb"]', 'div[data-q]'],
  /*
   * Google's own "Generating" bar: an answer not loaded yet. Every unopened
   * region carries one, on 2026-12-17 (78 of 78) and on 2026-12-20 (76 of 76),
   * and no loaded answer does (0 of 156). From 2026-12-20 the same skeleton also
   * holds the hidden "An AI Overview is not available for this search" and
   * "Can't generate an AI overview right now" lines, which is what the 12-20
   * capture stored as 80 answers.
   */
  generating: ['[role="progressbar"][aria-label="Generating"]'],
};

export const AI_OVERVIEW = {
  containers: [
    // Order is not authoritative here — aiOverview.ts picks whichever of these
    // holds the most text, because div.Fzsovc matched first on a real capture
    // with 11 characters while div.YzCcne held the answer and 31 links.
    'div.YzCcne',
    'div.Fzsovc',
    'div[data-subtree="aio"]',
    'div#m-x-content',
    'div[jsname="ffOcnc"]',
    'div[data-attrid="SGEAnswer"]',
    'div.YzCcne',
    'div[aria-label*="AI Overview" i]',
    'div[data-al-page-type="aio"]',
  ],
  heading: ['h1', 'h2', 'div[role="heading"]'],
  text: ['div[data-attrid] span', 'div.WaaZC', 'div[jsname="txFAF"]', 'p'],
  bullets: ['li'],
  sources: ['a[href^="http"]'],
  /*
   * The slot's own "AI Overview" label, matched by its text in aiOverview.ts;
   * this only says where to look. Measured on 164 captures (2026-09-04 to
   * 2026-10-15): the label is a div.Fzsovc[role=heading], beside a span.YWpX0d
   * placeholder that Google ships with an inline display:none.
   */
  label: ['div.Fzsovc[role="heading"]', '[role="heading"]'],
  /*
   * The AI Mode reply component. Its h3 reads "AI Mode reply for <query>" when
   * the slot holds a reply and no overview, and "AI Mode replied:" inside a
   * rendered overview too — which is why a marker alone never decides.
   */
  aiModeLabel: ['div[data-subtree="aimc"] h3', 'h3'],
  /*
   * The source cards, one per cited page, read in aiOverview.ts before the
   * domain chips. Alternatives, not parts: the first selector matching any
   * card in the slot is the card list.
   */
  sourceCards: ['li.Ioqnib', 'li.h7wxwc', 'div[data-src-id]'],
  /*
   * People Also Ask's own wrappers. An expanded answer can be drawn by the AI
   * Mode component, wrappers and cards and all; a container inside one of
   * these is that answer, never the overview.
   */
  notInside: ['div.related-question-pair', '[jsname="Cpkphb"]', 'div[data-initq]', 'div.cUnQKe', 'div[jscontroller="ogmBcd"]'],
  /** Inside a card: its link (a signed /goto) and the site name it shows. */
  sourceCardLink: ['a[href]'],
  sourceCardSiteName: ['span.EsfOKc'],
  /*
   * The "Show all" control under the source cards (aria-label "Show all related
   * results", a "Show all" and a hidden "Show less" inside). From 2026-12-20 the
   * slot draws three cards and loads the rest only when it is clicked; on
   * 2026-12-17 the same control was there with every card already drawn. It
   * sits beside the card list, in div.lDiRL after ul.hJYS7c; aiOverview.ts
   * takes it only from there, never from People Also Ask.
   */
  showAll: ['div.lDiRL [role="button"][aria-expanded]', '[role="button"][aria-expanded][aria-label^="Show all" i]'],
};

/*
 * Google's controls inside an overview or an AI Mode answer, read as its text
 * until 1.5.1: never part of it. Measured on the 2026-12-17 and 2026-12-20
 * captures, where they ran on after the answer:
 *
 *   data-xid Gd7Hsc, after its      the bar under each answer: "Copied to
 *   first row                       clipboard", Copy, Share, Good response, Bad
 *                                   response, More, "About this response",
 *                                   "About your location", "+9", and the
 *                                   feedback form under it ("Saved time …
 *                                   Submit … legal removal request")
 *   data-xid aim-bootstrapper-root  the follow-up box: "Shared 0 files", "Add
 *                                   files, tools, and select a model",
 *                                   Microphone, Send, "Ask about"
 *   data-xid a2jnbe                 its "Shared 0 files" header, which some
 *                                   overviews draw outside the box
 *   the buttons and dialog          the overview's "Show all"/"Show less",
 *                                   "Show more" with its hidden "Loading..."
 *                                   beside it in the one wrapper, and "My Ad
 *                                   Center"
 *
 * The bar's first row is kept: it is Google's disclaimer when there is one,
 * "AI can make mistakes, so double-check responses" on 16 of the overviews and
 * "This is for informational purposes only. For medical advice …" on the 15
 * medical ones, and empty otherwise. The answer itself is a sibling of the bar
 * (data-xid VpUvz), and the source cards are outside all of these, so neither
 * loses a word. Status lines and
 * the feedback region by role are there for when the data-xid names change.
 * These come out of a copy, for reading only: openAllSources still finds
 * "Show all" on the page.
 */
export const AI_CHROME = [
  '[data-xid="Gd7Hsc"] > div > :not(:first-child)',
  '[data-xid="aim-bootstrapper-root"]',
  '[data-xid="a2jnbe"]',
  '[role="status"]',
  '[role="alert"]',
  '[role="region"][aria-label="Feedback"]',
  '[role="button"][aria-label^="Show all" i]',
  '[role="button"][aria-label^="Show less" i]',
  '[role="button"][aria-label^="Show more" i]',
  ':has(> [role="button"][aria-label="Show more AI Overview" i])',
  '[role="dialog"][aria-label="My Ad Center"]',
];

/*
 * Google's labels around an AI answer, for screen readers and the AI Mode
 * conversation it is drawn in, read as its text until 1.5.2: never its words.
 * Measured on 88 stored pages (the fixtures, 2026-12-17, 2026-12-20 and the
 * three live 12-20 captures), each of these matched only the label beside it:
 *
 *   jsname wEmGkc                 the conversation's h1, "AI Mode Conversation"
 *                                 (70 pages)
 *   jsname DN6end                 the asker's turn: "You said: <query>" and
 *                                 the query again (70 pages)
 *   the h1's own parent           the conversation's header, the two above
 *                                 and its controls: from 2026-12-20 10:10 a
 *                                 "Back" button too. Never one holding an
 *                                 answer (data-subtree aimc), so a header
 *                                 drawn beside the answer costs no words
 *   h3[data-ignore-copy]          "AI Mode replied:" before each answer, or
 *                                 "AI Mode reply for <query>"; Google leaves
 *                                 it out of copied text too. The 2026-10
 *                                 fixtures draw the same h3 without the
 *                                 attribute, first in the div under aimc;
 *                                 no other h3 is in an AI answer on any page
 *   mark > [data-skip-highlighting]
 *                                 "[Highlight start]" and "[Highlight end]"
 *                                 around the sentence Google highlights; the
 *                                 sentence itself stays
 *
 * The "AI Overview" label stays, as it always has in overview text, and the
 * heading field still reads the h1. aiModeMarker reads the h3 on the page,
 * not this text, so an overview and a reply are told apart as before.
 */
export const AI_LABELS = [
  '[jsname="wEmGkc"]',
  '[jsname="DN6end"]',
  ':has(> [jsname="wEmGkc"]):not(:has([data-subtree="aimc"]))',
  'h3[data-ignore-copy]',
  '[data-subtree="aimc"] > div > h3',
  'mark > [data-skip-highlighting]',
];

/*
 * A code block in an AI answer keeps its code and nothing else, from 1.5.4.
 * On the 2026-12-20 captures (07:10 and 10:27, "How to make an LLMs.txt
 * file?") the block, div.aiModeUiCodeBlock__Container, draws above the code
 * its language ("markdown", read glued to the code's first line) and under
 * it "Use code with caution." and a copy button whose hidden tooltip reads
 * "Copy code text to clipboard.". All three sit in divs beside the one that
 * holds the <pre>, which nothing here can match.
 */
export const AI_CODE_CHROME = [
  '[class~="aiModeUiCodeBlock__Container"] > div > div:not(:has(pre))',
  '[class~="aiModeUiCodeBlock__Container"] > div > div > div:not(:has(pre))',
];

/** What is in an AI answer but not its words: Google's controls and labels. */
export const AI_NOT_TEXT = [...AI_CHROME, ...AI_LABELS, ...AI_CODE_CHROME];

export const FEATURED_SNIPPET = [
  'div.xpdopen',
  'block-component',
  'div[data-tts="answers"]',
  'div.g.mnr-c.g-blk',
];

export const RELATED_SEARCHES = {
  containers: ['#botstuff div.oIk2Cb', 'div[data-abe]', 'div.AJLUJb', '#brs'],
  items: ['a', 'div[role="link"]', 'b'],
};

export const PEOPLE_ALSO_SEARCH_FOR = ['div.s75CSd', 'div[data-hveid] g-inline-list a'];

/*
 * The map pack. Google redrew it between 2026-12-20 and 2026-12-22: the four
 * selectors of the day found 3 to 4 elements on each of the seven local searches of
 * 12-17 and 12-20 and none on 12-22, with the pack still on all seven pages.
 *
 *   lcl-place-tile   one per listing from 12-22 (3 or 4 a pack, sponsored ones
 *                    included), in the attribute Google names the component by
 *   the link         "More places" / "More businesses", by its URL parameters
 *                    and not by a class: the same on all three dates, so it
 *                    should outlast the next redraw of the tiles
 *
 * On the 20 pages of 12-22 both match the pack and nothing else: the business
 * cards an AI answer draws (name, rating, town) carry neither. The old ones
 * stay, for re-reads and because Google still served the old pack to some
 * searches on 12-22.
 *
 * All but #lu_map, out from 1.5.6: it is the map of one place, in a business's
 * knowledge panel or over a street address, and never the pack's. Of the 1,837
 * pages stored to 2026-12-22, 451 have a pack and #lu_map is on none of those
 * packs; on 46 others it was the only match, and the reader reported a pack
 * that was not there.
 */
export const LOCAL_PACK = [
  'div[data-rc_ludocids]',
  'div.rllt__details',
  'div[jscontroller="J7Ku5b"]',
  '[data-ssid="lcl-place-tile"]',
  '#rcnt a[href*="udm=local"][href*="lsack="]',
];

/** A business card inside an AI Overview or a People Also Ask answer is that answer's, never the pack. */
export const LOCAL_PACK_NOT_INSIDE = [...AI_OVERVIEW.containers, ...AI_OVERVIEW.notInside, '[data-subtree="aimc"]'];

/*
 * The hotel box: dates, three hotels with a price and a rating, a map and
 * "More hotels". Google draws it where a local search has the map pack, and it
 * carries none of the pack's markers, so parser 1.5.7 reported nothing on both
 * hotel searches of 2026-12-23. Every hotel in it, "More hotels" and the map
 * link to /travel/search, and the row of hotels is labelled "Hotel suggestions"
 * (in English, as hl=en). Neither is on any page stored before that day.
 */
export const HOTEL_PACK = ['a[href*="/travel/search?"]', '[aria-label="Hotel suggestions"]'];

/**
 * Nor is it the box when the link is in one hotel's own panel beside the results:
 * "1,930 Google reviews" and "View 3 more" go to /travel/search too, on "seo hotel
 * website" of 2026-12-23, which has no box.
 */
export const HOTEL_PACK_NOT_INSIDE = [...LOCAL_PACK_NOT_INSIDE, '#rhs'];

/** Feature detection: first selector that matches marks the feature present. */
export const FEATURE_MARKERS: Record<string, string[]> = {
  ai_overview: AI_OVERVIEW.containers,
  featured_snippet: FEATURED_SNIPPET,
  people_also_ask: PAA.containers,
  local_pack: LOCAL_PACK,
  hotel_pack: HOTEL_PACK,
  video_carousel: ['div[data-vurl]', 'g-scrolling-carousel video-voyager', 'div.RzdJxc'],
  news: ['g-section-with-header div.SoaBEf', 'div[data-news-cluster-id]'],
  top_stories: ['div[aria-label="Top stories" i]', 'g-section-with-header h2'],
  images: ['div[data-lpage]', 'g-section-with-header div.eA0Zlc', 'div.islrc'],
  shopping: ['div.sh-dgr__content', 'div[data-pla-adid]', 'div.commercial-unit-desktop-top'],
  discussions: ['div[aria-label*="Discussions" i]', 'div.LJ7wUe'],
  twitter: ['g-scrolling-carousel[data-hveid] a[href*="twitter.com"]', 'a[href*="x.com/"]'],
  reddit: ['a[href*="reddit.com"]'],
  knowledge_panel: ['#rhs div.kp-wholepage', 'div[data-attrid="kc:/"]', '#kp-wp-tab-overview'],
  related_searches: RELATED_SEARCHES.containers,
  people_also_search_for: PEOPLE_ALSO_SEARCH_FOR,
  sitelinks: SITELINKS,
  ads: ['#tads', '#bottomads', 'div[data-text-ad]', 'span[aria-label="Ad" i]'],
};

/** Ads must never be counted as organic, so their markers are checked per block. */
export const AD_MARKERS = [
  '[data-text-ad]',
  'span.U3A9Ac',
  'span[aria-label="Ad" i]',
  'div[aria-label="Ads" i]',
];

/**
 * Pages Google puts in front of the results that only the person answers: its
 * consent page ("Before you continue to Google") and its unusual-traffic
 * reCAPTCHA. The reader clicks nothing while either shows (metadata.ts,
 * googleInterstitial). Both are usually pages of their own (consent.google.com,
 * /sorry/), where the content script never runs; these are for the times they
 * are drawn over a results page. The texts are matched in English, as hl=en.
 */
export const INTERSTITIAL = {
  consent: ['form[action*="consent.google."]', 'iframe[src*="consent.google."]'],
  /** A dialog is the consent page only when it says so: results pages carry dialogs of their own. */
  dialogs: ['[role="dialog"]', '[aria-modal="true"]'],
  consentText: /Before you continue to Google/i,
  captcha: ['iframe[src*="recaptcha"]', 'form#captcha-form', 'div#recaptcha', 'form[action*="/sorry/"]'],
  captchaText: /unusual traffic from your computer network/i,
};

/** Snapshot only the results column, not the whole document. */
export const SNAPSHOT_ROOTS = ['#rcnt', '#center_col', '#search', 'div[role="main"]'];
