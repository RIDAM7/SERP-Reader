/**
 * People Also Ask.
 *
 * Answers are mostly lazy: Google ships the questions in the DOM and fetches
 * an answer body only when one is opened, though now and then the first
 * question's answer arrives already rendered and collapsed. So a plain read
 * returns questions with few or no answers, which is the honest default —
 * `expanded: false` says the answer was never rendered rather than implying it
 * was empty.
 *
 * `expandPAA` opens them one at a time, and waits for each answer before the
 * next. That is a deliberate speed limit, not an oversight: this is a reader
 * driven by a person clicking a button, and hammering the accordion would make
 * it look like something else. From 2026-12-20 every answer is an AI answer
 * Google writes after the click, so the wait is for it to finish, not a pause.
 */
import type { PAAAnswerStatus, PAAItem } from '../types/serp';
import { AIO_PLACEHOLDER, cardSources, writingShown } from './aiOverview';
import { AI_NOT_TEXT, PAA } from './selectors';
import {
  cleanUrl, closestAny, domainOf, hiddenInMarkup, isGoogleInternal, pick, pickAll, text, textFrom, visibleText,
} from './utils';

function questionOf(container: Element): string {
  const attr = container.getAttribute('data-q') ?? container.getAttribute('data-initq');
  if (attr?.trim()) return attr.trim();
  const q = textFrom(container, PAA.question);
  if (q) return q;
  // On the current layout the toggle's own text IS the question.
  return text(container);
}

/**
 * Is this actually a question, or a section label that slipped through?
 *
 * A real capture produced "AI Overview" and "Write Answer-First Content" as PAA
 * entries. Neither is a question, and both came from wrapper elements. Length
 * bounds plus a question mark or an interrogative opener removes them without
 * hard-coding the specific strings that happened to leak.
 */
function looksLikeQuestion(q: string): boolean {
  if (q.length < 8 || q.length > 200) return false;
  if (q.includes('{') || q.includes('}')) return false; // leaked CSS
  return q.includes('?') || /^(how|what|why|when|where|who|which|is|are|can|does|do|should|will)\b/i.test(q);
}

/**
 * The accordion toggle a container opens with.
 *
 * On today's layout the container IS the toggle: PAA.containers picks the
 * elements carrying aria-expanded. The expand pass used to search inside it
 * for a toggle, found none, and reached the toggle only through the question's
 * pair, then a second time through the whole block, whose first toggle that
 * second click closed again. Older layouts wrap the toggle, so a descendant is
 * still looked for.
 */
function toggleOf(container: Element): HTMLElement | null {
  if (container.hasAttribute('aria-expanded') || container.getAttribute('role') === 'button') {
    return container as HTMLElement;
  }
  return pick(container, PAA.toggle) as HTMLElement | null;
}

/**
 * Where a question's answer renders.
 *
 * Not inside the toggle, which holds the question alone. Google draws the
 * answer in a sibling region, div.bCOlv, that the toggle names in
 * aria-controls; before the answer loads it holds a spinner, a hidden "An
 * error has occurred" line and three "Ask anything in AI Mode" chips, none of
 * which PAA.answer matches. A toggle naming no region falls back to the
 * question's own pair.
 */
function answerRegion(el: Element): Element {
  for (const id of (el.getAttribute('aria-controls') ?? '').split(/\s+/).filter(Boolean)) {
    const region = el.ownerDocument?.getElementById(id);
    if (region) return region;
  }
  return closestAny(el, PAA.pair) ?? el;
}

/**
 * The answer's source.
 *
 * An AI answer cites source cards, each a signed /goto, and the first card is
 * read as the overview's are: its link, and its domain from the card's markup
 * or the region's source record. A snippet answer has a direct link instead.
 */
function sourceOf(region: Element, pageUrl: string): { url?: string; domain?: string } {
  const card = cardSources(region, pageUrl)[0];
  if (card) return { url: card.url, domain: card.domain || undefined };
  for (const a of pickAll(region, PAA.sourceLink)) {
    const url = cleanUrl(a.getAttribute('href'), pageUrl);
    if (url && !isGoogleInternal(url)) return { url, domain: domainOf(url) };
  }
  return {};
}

/** Is all that is left of this text Google's placeholder lines? */
const onlyPlaceholder = (t: string): boolean => !t.replace(AIO_PLACEHOLDER, '').replace(/[\s.]+/g, '');

/**
 * The answer in a region: its visible text, never the placeholder.
 *
 * Google's skeleton for an unloaded answer is a div.YzCcne, which PAA.answer
 * matches, holding an empty spinner, the "Generating" bar and, from 2026-12-20,
 * two hidden lines: "An AI Overview is not available for this search" and
 * "Can't generate an AI overview right now. Try again later." text() read
 * those as the answer; the expand pass then took every question for answered
 * and opened none. Hidden lines are not read now, and a region showing only
 * the placeholder has no answer: it is Google saying so (statusOf).
 */
function answerText(region: Element): string {
  for (const el of pickAll(region, PAA.answer)) {
    // An AI Mode answer carries Google's bar (copy, share, good/bad response) and labels: not the answer.
    const t = visibleText(el, AI_NOT_TEXT);
    if (t && !onlyPlaceholder(t)) return t;
  }
  return '';
}

/** Google's "Generating" bar in the region, not hidden: the answer has not landed. */
const generating = (region: Element): boolean =>
  pickAll(region, PAA.generating).some((el) => !hiddenInMarkup(el, region)) || writingShown(region);

/** Google visibly saying it has no answer: a placeholder line in the region, not hidden. */
function refused(region: Element): boolean {
  for (const el of Array.from(region.querySelectorAll('span, div'))) {
    if (el.children.length && !Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
    const t = text(el);
    if (t && t.length < 200 && onlyPlaceholder(t) && !hiddenInMarkup(el, region)) return true;
  }
  return false;
}

function statusOf(region: Element, answer: string): PAAAnswerStatus | undefined {
  if (answer) return 'answered';
  if (refused(region)) return 'unavailable';
  if (generating(region)) return 'not loaded';
  return undefined;
}

const answerOf = (el: Element): string => answerText(answerRegion(el));

export function parsePAA(doc: Document, pageUrl: string): PAAItem[] {
  const containers = pickAll(doc, PAA.containers);
  const out: PAAItem[] = [];
  const seen = new Set<string>();
  /*
   * One toggle, one question. A container whose toggle is already read is the
   * same question's pair, or the whole block, whose data-initq is the search
   * itself: "how to get recommended by chatgpt" was recorded as one of its own
   * PAA questions that way.
   */
  const read = new Set<Element>();

  for (const c of containers) {
    const toggle = toggleOf(c);
    if (toggle && read.has(toggle)) continue;
    const question = questionOf(c);
    if (!question || !looksLikeQuestion(question)) continue;
    const key = question.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (toggle) read.add(toggle);

    const region = answerRegion(toggle ?? c);
    const answer = answerText(region);
    // A source is the answer's: none is read for a placeholder or a skeleton.
    const { url, domain } = answer ? sourceOf(region, pageUrl) : {};
    const answerStatus = statusOf(region, answer);

    out.push({
      order: out.length + 1,
      question,
      answer: answer || undefined,
      sourceUrl: url,
      sourceDomain: domain,
      expanded: Boolean(answer),
      ...(answerStatus ? { answerStatus } : {}),
    });
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How one opened question's answer came out, and how long it was waited for. */
export interface PAAOutcome {
  question: string;
  state: PAAAnswerStatus;
  /** Answered, but Google was still writing it when the wait ran out: captured as it stood. */
  unfinished?: boolean;
  /** Clicked, and the question never opened: Google's page was not acting on clicks. */
  ignored?: boolean;
  waitedMs: number;
}

/** Has Google acted on the click? A toggle that carries no aria-expanded cannot say, and counts as open. */
const openNow = (t: Element): boolean => (t.getAttribute('aria-expanded') ?? 'true') === 'true';

/**
 * Up to `takeMs` for the question to open, then up to `timeoutMs` more for
 * the answer to finish.
 *
 * Two waits, because they are two things. Google holds a click made before its
 * scripts have loaded and acts on it when they do (content/settle.ts,
 * pageLoaded), so a question still closed is not an answer that failed: on
 * 2026-12-22 the one clock ran out on both, 31 s after a click Google acted on
 * six seconds later. It is never clicked again meanwhile, since two held
 * clicks open it and close it.
 *
 * An AI answer is written after the click, so the first text to appear is not
 * the answer yet. Finished means an answer with no "Generating" bar or
 * "Thinking" line left, or Google showing its placeholder, and either one
 * unchanged for `quietMs`. The region is looked up on every poll: Google
 * replaces the skeleton rather than filling it.
 */
async function awaitAnswer(
  toggle: Element,
  delayMs: number,
  quietMs: number,
  timeoutMs: number,
  takeMs: number,
): Promise<Omit<PAAOutcome, 'question'>> {
  const started = Date.now();
  await sleep(delayMs);
  let seen = '';
  let since = Date.now();
  let openedAt: number | undefined;
  for (;;) {
    const region = answerRegion(toggle);
    const answer = answerText(region);
    const busy = generating(region);
    const state: PAAAnswerStatus = answer ? 'answered' : refused(region) ? 'unavailable' : 'not loaded';
    const now = Date.now();
    const look = `${state}|${answer.length}|${busy}`;
    if (look !== seen) {
      seen = look;
      since = now;
    }
    if (state !== 'not loaded' && !busy && now - since >= quietMs) return { state, waitedMs: now - started };
    if (openedAt === undefined && (openNow(toggle) || state !== 'not loaded')) openedAt = now;
    if (openedAt === undefined) {
      if (now - started >= takeMs) return { state, ignored: true, waitedMs: now - started };
    } else if (now - openedAt >= timeoutMs) {
      return state === 'answered' && busy
        ? { state, unfinished: true, waitedMs: now - started }
        : { state, waitedMs: now - started };
    }
    await sleep(250);
  }
}

/**
 * Open each question, wait for its answer to finish, and re-read.
 *
 * Optional. Each toggle is clicked once, and never when it is open or its
 * answer is already rendered, because a click there closes it. Each is
 * scrolled into view first, so the person watching sees which one is opening,
 * and the next is opened only once this one's answer is in, Google has said it
 * has none, or `timeoutMs` has passed. Two questions in a row with nothing
 * after the full wait stop the pass: Google is not answering this page, and
 * the rest would cost the same wait for the same nothing. One question that
 * never opened in `takeMs` stops it too: the page is not acting on clicks, and
 * more of them would only be held as well. Google adds
 * questions below the ones opened; those are read, not opened. Returns the
 * re-parsed list; on any failure it returns what it has rather than throwing,
 * because a partial expansion is still more than none.
 */
export async function expandPAA(
  doc: Document,
  pageUrl: string,
  opts: {
    delayMs?: number;
    max?: number;
    timeoutMs?: number;
    quietMs?: number;
    takeMs?: number;
    onProgress?: (n: number, of: number) => void;
    onAnswer?: (outcome: PAAOutcome) => void;
    /** The pass stopped early, with `left` questions not opened. */
    onGiveUp?: (left: number) => void;
  } = {},
): Promise<PAAItem[]> {
  const delay = opts.delayMs ?? 700;
  const max = opts.max ?? 10;
  const timeout = opts.timeoutMs ?? 30000;
  const quiet = opts.quietMs ?? 1500;
  const take = opts.takeMs ?? 45000;

  const toggles = new Map<HTMLElement, string>();
  for (const c of pickAll(doc, PAA.containers)) {
    const toggle = toggleOf(c);
    const question = questionOf(c);
    if (toggle && !toggles.has(toggle) && looksLikeQuestion(question)) toggles.set(toggle, question);
  }
  const closed = (t: HTMLElement) => t.getAttribute('aria-expanded') !== 'true' && !answerOf(t);
  const todo = [...toggles.keys()].filter(closed).slice(0, max);

  let nothing = 0;
  for (const [i, toggle] of todo.entries()) {
    if (!closed(toggle)) continue;
    opts.onProgress?.(i + 1, todo.length);
    try {
      toggle.scrollIntoView?.({ block: 'center' });
      toggle.click();
    } catch {
      continue;
    }
    const outcome = await awaitAnswer(toggle, delay, quiet, timeout, take);
    opts.onAnswer?.({ question: toggles.get(toggle) ?? '', ...outcome });
    nothing = outcome.state === 'not loaded' ? nothing + 1 : 0;
    if (nothing >= 2 || outcome.ignored) {
      if (i + 1 < todo.length) opts.onGiveUp?.(todo.length - i - 1);
      break;
    }
  }

  return parsePAA(doc, pageUrl);
}

export const _internal = { questionOf, text };
