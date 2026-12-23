/**
 * Shared helpers. No selector literals here — those live in selectors.ts.
 */

/** First element matching any selector in the list, or null. */
export function pick(root: ParentNode, selectors: string[]): Element | null {
  for (const sel of selectors) {
    try {
      const el = root.querySelector(sel);
      if (el) return el;
    } catch {
      // An invalid selector must not take the whole extraction down.
    }
  }
  return null;
}

/** Everything matching any selector in the list, de-duplicated, in DOM order. */
export function pickAll(root: ParentNode, selectors: string[]): Element[] {
  const seen = new Set<Element>();
  for (const sel of selectors) {
    try {
      for (const el of Array.from(root.querySelectorAll(sel))) seen.add(el);
    } catch {
      /* ignore a selector Google's markup has outgrown */
    }
  }
  return [...seen];
}

/** The element itself or its nearest ancestor matching any selector in the list, or null. */
export function closestAny(el: Element, selectors: string[]): Element | null {
  for (const sel of selectors) {
    try {
      const found = el.closest(sel);
      if (found) return found;
    } catch {
      /* ignore a selector Google's markup has outgrown */
    }
  }
  return null;
}

/**
 * Visible text, with `<style>` and `<script>` contents removed first.
 *
 * `textContent` includes the text inside a `<style>` tag, and Google inlines
 * scoped CSS *inside* result and PAA containers. Reading a PAA question without
 * this returns things like
 * `How to answer engine optimization?.XTvndd:not(.k9pDj){padding-left:16px`.
 *
 * Cloning to strip them keeps the live DOM untouched, which matters because
 * this runs on the user's real page.
 */
export function text(el: Element | null | undefined): string {
  if (!el) return '';
  let source: Element = el;
  try {
    if (el.querySelector('style, script, noscript, template')) {
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('style, script, noscript, template').forEach((n) => n.remove());
      source = clone;
    }
  } catch {
    /* cloning failed; fall back to the original and accept the noise */
  }
  return (source.textContent ?? '').replace(/\s+/g, ' ').trim();
}

const hiddenByOwnMarkup = (e: Element): boolean => {
  const style = (e.getAttribute('style') ?? '').replace(/\s+/g, '').toLowerCase();
  return style.includes('display:none') || style.includes('visibility:hidden') || e.hasAttribute('hidden');
};

/**
 * Hidden in the markup itself: an inline display:none or visibility:hidden, or
 * the `hidden` attribute, on the element or any ancestor up to `within`.
 *
 * Markup only, never getComputedStyle, so a live capture and a re-parse of its
 * snapshot under Node give the same answer — the lesson of domainFromCite. It is
 * enough for Google's placeholders: on all 164 captures to 2026-10-15 Google hid
 * the overview's with an inline style, and the People Also Ask skeleton of
 * 2026-12-20 hides its own the same way. aria-hidden is not hiding: it hides
 * from screen readers, not from the eye.
 */
export function hiddenInMarkup(el: Element, within?: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) {
    if (hiddenByOwnMarkup(e)) return true;
    if (e === within) break;
  }
  return false;
}

/** Every element inside `el` matching any of `selectors`; a bad selector is skipped. */
function matchesIn(el: Element, selectors: string[]): Element[] {
  const out: Element[] = [];
  for (const sel of selectors) {
    try {
      out.push(...Array.from(el.querySelectorAll(sel)));
    } catch {
      /* ignore */
    }
  }
  return out;
}

/**
 * text(), less the elements inside `el` matching `without`: Google's controls
 * and labels in an answer (AI_NOT_TEXT), for one.
 */
export function textWithout(el: Element | null | undefined, without: string[]): string {
  if (!el) return '';
  try {
    if (!matchesIn(el, without).length) return text(el);
    const clone = el.cloneNode(true) as Element;
    for (const n of matchesIn(clone, without)) n.remove();
    return text(clone);
  } catch {
    return text(el);
  }
}

/**
 * text(), less what the markup hides inside the element, and less anything
 * matching `without`.
 *
 * For an answer region, whose loading skeleton carries Google's hidden "An AI
 * Overview is not available for this search" lines from 2026-12-20: text()
 * read them as the answer to all 80 questions of that morning's capture. Only
 * descendants are judged, not the element's own ancestors, so an answer Google
 * ships rendered inside a collapsed question still reads.
 */
export function visibleText(el: Element | null | undefined, without: string[] = []): string {
  if (!el) return '';
  try {
    const hides = Array.from(el.querySelectorAll('[style], [hidden]')).some(hiddenByOwnMarkup);
    if (!hides) return textWithout(el, without);
    const clone = el.cloneNode(true) as Element;
    for (const n of Array.from(clone.querySelectorAll('[style], [hidden]'))) if (hiddenByOwnMarkup(n)) n.remove();
    return textWithout(clone, without);
  } catch {
    return text(el);
  }
}

/**
 * Every match of the FIRST selector in the list that matches anything.
 *
 * For a list whose entries are alternatives rather than parts, where a union
 * would mix two things: one generation of Google's source cards per list
 * entry, never a list that adds the next generation's cards to the last's.
 * Answer Reader's firstGroup.
 */
export function firstGroup(root: ParentNode, selectors: string[]): Element[] {
  for (const sel of selectors) {
    try {
      const found = Array.from(root.querySelectorAll(sel));
      if (found.length) return found;
    } catch {
      /* ignore a selector Google's markup has outgrown */
    }
  }
  return [];
}

/** First non-empty text from a list of selectors. */
export function textFrom(root: ParentNode, selectors: string[]): string {
  for (const sel of selectors) {
    try {
      for (const el of Array.from(root.querySelectorAll(sel))) {
        const t = text(el);
        if (t) return t;
      }
    } catch {
      /* ignore */
    }
  }
  return '';
}

/**
 * Google wraps some outbound links as /url?q=… — unwrap those to the real
 * destination, and leave everything else alone.
 */
export interface ResolvedHref {
  url: string;
  /** True when `url` is a Google redirect whose destination is not in the DOM. */
  isRedirect: boolean;
}

/**
 * Turn a result's href into something usable.
 *
 * Three shapes appear on Google today:
 *
 *   1. A direct `https://…` link.
 *   2. `/url?q=https://…` — the old wrapper, unwrapped here to the real URL.
 *   3. `/goto?url=CAESpAEB…` — the current one, where the destination is an
 *      encoded, signed protobuf blob. It is *not* recoverable from the page:
 *      the `ping` attribute carries the same blob, no other anchor in the block
 *      holds the destination, and no data attribute does either. Verified
 *      against a live SERP rather than assumed.
 *
 * For (3) the honest answer is to keep the redirect — it is a real URL that
 * resolves when clicked — and say so with `isRedirect`. Reconstructing a
 * destination from the `cite` breadcrumb would look tidier and be a guess, and
 * a fabricated URL in a research dataset is worse than an honest redirect.
 *
 * The domain is recovered separately from `cite`, which is what analysis keys
 * on anyway.
 */
export function resolveHref(href: string | null | undefined, pageUrl: string): ResolvedHref | null {
  if (!href) return null;
  let u: URL;
  try {
    u = new URL(href, pageUrl);
  } catch {
    return null;
  }

  const isGoogleHost = /(^|\.)google\.[a-z.]+$/i.test(u.hostname);

  if (isGoogleHost && (u.pathname === '/url' || u.pathname === '/goto')) {
    const candidate = u.searchParams.get('q') ?? u.searchParams.get('url');
    if (candidate && /^https?:\/\//i.test(candidate)) {
      try {
        const real = new URL(candidate);
        return { url: real.href, isRedirect: false };
      } catch {
        /* fall through and keep the redirect */
      }
    }
    return { url: u.href, isRedirect: true };
  }

  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  return { url: u.href, isRedirect: false };
}

/** Back-compat helper: the URL only, or null. */
export function cleanUrl(href: string | null | undefined, pageUrl: string): string | null {
  return resolveHref(href, pageUrl)?.url ?? null;
}

/**
 * The domain from a `<cite>` breadcrumb: `https://www.forbes.com › Innovation › AI`.
 *
 * The only reliable source of a destination domain when the link is a redirect.
 * The breadcrumb segments after the host are Google's display form and are not
 * a real path, so they are deliberately not used to build a URL.
 */
/** A hostname shape: labels separated by dots, ending in a real-looking TLD. */
const HOSTNAME = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function domainFromCite(citeText: string): string {
  if (!citeText) return '';

  /*
   * Cut the host out with string work. `new URL()` must never see this.
   *
   * A cite is not a URL. Google writes `https://host › path › path`, and also
   * `https://host · Sep 26, 2025`, and on a video `26.9K+ views · 4 months ago`.
   * Handing any of those to the URL parser asks it to guess, and Chrome and
   * Node guess DIFFERENTLY. Run in both:
   *
   *   new URL('https://university.webflow.com · Sep 26, 2025').hostname
   *     Chrome -> university.webflow.xn--com%20%20sep%2026,%202025-bgb
   *     Node   -> university.webflow.com
   *
   * That divergence cost a real result. The extension runs in Chrome, got the
   * punycode, failed the hostname guard below and dropped "Introduction to
   * Answer Engine Optimization" from position 1 — on two separate captures of
   * "answer engine optimization", a month apart. Re-parsing the same snapshot
   * under Node kept it, which is the only reason the disagreement surfaced.
   *
   * No test could have caught it: the suite runs on linkedom under Node, where
   * the bug does not reproduce. A green suite says the logic is right, not that
   * the runtime agrees with it.
   *
   * The host is just the first token — everything before whitespace or a
   * separator, once the scheme is gone. No parser, so no divergence.
   */
  const candidate = citeText
    .replace(/^\s*https?:\/\//i, '')
    .trim()
    .split(/[\s›»·|,]+/)[0]
    .replace(/[/:].*$/, '')
    .replace(/^www\./i, '')
    .toLowerCase();

  /*
   * Validate the shape before believing it.
   *
   * Not every cite holds a URL at all. A video result's reads "26.9K+ views · 4
   * months ago", whose first token is `26.9k+` — not hostname-shaped, so it is
   * rejected here. Before this guard existed that string became a punycode
   * domain and put a video carousel entry at organic position 1 in the first
   * real capture.
   *
   * A block with no parseable destination is not one we can honestly report a
   * domain for.
   */
  return HOSTNAME.test(candidate) ? candidate : '';
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Hosts in a card's markup that are Google's plumbing or a namespace, never the publisher. */
const MARKUP_NOISE_HOSTS = /^google[.][a-z.]+$|(^|[.])(gstatic[.]com|googleusercontent[.]com|googleapis[.]com|w3[.]org|schema[.]org)$/i;

/**
 * A destination domain read from a source card's own markup, for a card whose
 * link is a signed /goto.
 *
 * Google's AI Mode component draws a source as a card with a site name
 * ("Microsoft Learn", "Roadmap.sh") and no bare domain anywhere in its text,
 * which is why the domain chips stopped yielding citations. The origin is
 * usually still in the card: in a favicon request
 * (`faviconV2?url=https://www.udemy.com`, or `=` in its inline data), or
 * elsewhere in its markup. On the "ai engineer career" capture that is 15 of
 * 19 cards; the other four are YouTube cards with a thumbnail and no origin,
 * and domainFromSourceRecord answers for them. Nothing is reconstructed from a
 * site name.
 *
 * Answer Reader's domainFromMarkup, with the host cut out by string work rather
 * than `new URL()` — the domainFromCite lesson: whatever the favicon parameter
 * holds is not handed to a parser that Chrome and Node run differently.
 * `outerHTML` is markup, so a live capture and its snapshot agree: Chrome
 * writes `&amp;` where linkedom writes `&`, and both end the parameter there.
 */
export function domainFromMarkup(el: Element): string {
  const html = el.outerHTML ?? '';
  const favicon = html.match(/faviconV2\?url(?:=|\\u003d|%3D)(https?:\/\/[^&"'\\\s]+)/i);
  const origins = [favicon?.[1], ...Array.from(html.matchAll(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,24}(?=[/"'&\\\s:]|$)/gi), (m) => m[0])];
  for (const origin of origins) {
    if (!origin) continue;
    const host = origin
      .replace(/^https?:\/\//i, '')
      .replace(/[/?#:].*$/, '')
      .replace(/^www\./i, '')
      .toLowerCase();
    // Google's own properties that publish (developers.google.com, cloud.google.com) stay: see GOOGLE_UI_HOSTS.
    if (HOSTNAME.test(host) && !MARKUP_NOISE_HOSTS.test(host)) return host;
  }
  return '';
}

/**
 * The origin the page's own source record pairs with one /goto link.
 *
 * For a card whose markup names no origin: the light YouTube, Instagram and
 * LinkedIn cards, 118 of the 632 linked cards on prokopi.in's 2026-10-15
 * captures. The AI Mode component keeps a record per source in its inline
 * data, as `"https://www.youtube.com",["YouTube","Jean Lee"],"/goto?url=CAESawHr…"`
 * — the origin, the names the card shows, and the card's exact signed link.
 * All 118 have one inside the slot; on the 508 cards where the card's markup
 * and the record both name a domain, they agree every time.
 *
 * Keyed by the whole link, so a record can only answer for its own card.
 * Quotes appear as `"` in a script and `&quot;` in an attribute, `=` as itself
 * or `=`, in Chrome and linkedom alike.
 */
export function domainFromSourceRecord(html: string, href: string | null | undefined): string {
  const blob = (href ?? '').match(/[?&]url=([A-Za-z0-9_-]{16,})/)?.[1];
  if (!blob) return '';
  const q = '(?:"|&quot;)';
  const record = new RegExp(
    `${q}(https?://[a-z0-9.-]+[.][a-z]{2,24})${q},\\[[^\\]]{0,400}\\],${q}/goto[?]url(?:=|\\\\u003d)${blob}(?![A-Za-z0-9_-])`,
    'i',
  );
  const host = (html.match(record)?.[1] ?? '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').toLowerCase();
  return HOSTNAME.test(host) && !MARKUP_NOISE_HOSTS.test(host) ? host : '';
}

/** An outbound link's aria-label without the screen-reader suffix Google appends: "Title. Opens in new tab.", "…, video, open in an external site". */
export function cleanLabel(label: string | null | undefined): string {
  return (label ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\.?\s*Opens in (a )?new (tab|window)\.?$/i, '')
    .replace(/,?\s*open in an external site\.?$/i, '')
    .trim();
}

/**
 * Google's own search chrome — NOT everything Google happens to publish.
 *
 * The old test excluded every `*.google.com` subdomain. That threw away
 * `developers.google.com`, which ranked organically on two of the three real
 * captures ("Best practices for ecommerce sites in Google Search", "Google's
 * Guide to Optimizing for Generative AI Features") — while the AI Overview
 * parser, which applies no such filter, went on citing it.
 *
 * The dataset therefore reported developers.google.com as cited-but-not-ranking.
 * That is a fabricated divergence in the one measurement this tool exists to
 * make, so the rule is now: exclude the hosts that ARE the search product, and
 * treat every other Google property as the publisher it is.
 *
 * The old regex also missed the `.google` gTLD, so `search.google`, `ai.google`
 * and `blog.google` were already being kept — inconsistently.
 */
const GOOGLE_UI_HOSTS = [
  /^(www[.])?google[.][a-z.]+$/i, // the SERP host itself
  /^(accounts|policies|myaccount|myactivity|maps)[.]google[.][a-z.]+$/i,
  /(^|[.])gstatic[.]com$/i,
  /(^|[.])googleusercontent[.]com$/i,
];

/**
 * search.google.com is a publisher (Search Console, the Rich Results Test), all
 * but /local/: that is where the cards of a hotel carousel lead. Parser 1.5.7
 * counted 14 hotels in Machakos as results 11 to 24 of "seo hotel website" on
 * 2026-12-23.
 */
const GOOGLE_UI_PATH = /^search[.]google[.][a-z.]+[/]local[/]/i;

export function isGoogleInternal(url: string): boolean {
  try {
    const u = new URL(url);
    const h = u.hostname;
    return GOOGLE_UI_HOSTS.some((re) => re.test(h)) || GOOGLE_UI_PATH.test(h + u.pathname);
  } catch {
    return true;
  }
}

/**
 * Canonical form for de-duplication only — never stored.
 *
 * Strips the scheme, www, tracking parameters and a trailing slash, so the same
 * page linked twice on one SERP counts once. Deliberately conservative: it does
 * not strip meaningful query strings, because ?page=2 is a different page.
 */
export function canonicalKey(url: string): string {
  try {
    const u = new URL(url);
    for (const p of [...u.searchParams.keys()]) {
      if (/^(utm_|gclid|fbclid|ref|referrer|sourceid|ved|usg|sa|ei)/i.test(p)) u.searchParams.delete(p);
    }
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.hostname.replace(/^www\./, '')}${path}${u.search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

/** Is `el` inside any element matching one of these selectors? */
export function isInside(el: Element, root: ParentNode, containerSelectors: string[]): boolean {
  for (const sel of containerSelectors) {
    let container: Element | null;
    try {
      container = el.closest(sel);
    } catch {
      continue;
    }
    if (container && container !== el) return true;
    // `closest` misses containers that are not ancestors in odd shadow-ish
    // layouts, so fall back to a contains check against the matched roots.
    try {
      for (const c of Array.from(root.querySelectorAll(sel))) {
        if (c !== el && c.contains(el)) return true;
      }
    } catch {
      /* ignore */
    }
  }
  return false;
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `serp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
