/**
 * Content script: reads the SERP that is already on screen.
 *
 * It never searches on its own. A capture happens because a person pressed a
 * button — Collect in the popup or the floating panel, or Next on a queue.
 * Next is the one place it navigates: it opens the search the person asked for
 * with that click, and the page it lands on is captured once it settles.
 *
 * Storage is not done here. This script runs in google.com's origin, so its
 * IndexedDB would belong to Google rather than the extension; the parsed record
 * is handed to the service worker, which owns the database.
 */
import { collectSerp, expandPAA, googleInterstitial, isGoogleSerp, openAllSources } from '../parser';
import { parsePAA } from '../parser/paa';
import { nextItem, progress, type Queue } from '../queue/queue';
import { getQueue, getSettings, onQueueChange, openNext, takePending, updateItem } from '../queue/store';
import { mountFloatingButton, type FloatingUI } from './floating-ui';
import { pageLoaded, pageSettled } from './settle';
import type { ContentRequest, ContentResponse } from '../types/messages';
import type { SerpData } from '../types/serp';

const onSerp = () => isGoogleSerp(location.href);

/** Said instead of clicking: the reader never answers Google's consent page or its CAPTCHA. */
const ASKED = {
  consent: 'Google is showing its consent page ("Before you continue to Google"). Answer it yourself; SERP Reader clicked and saved nothing. Then press Collect, or Retry failed for a queue.',
  captcha: "Google is asking you to confirm you're not a robot. Answer it yourself; SERP Reader clicked and saved nothing. Then press Collect, or Retry failed for a queue.",
} as const;

const seconds = (ms: number) => Math.round(ms / 1000);

/** How the wait for Google's page to load came out; see settle.ts, pageLoaded. */
type PageLoad = Awaited<ReturnType<typeof pageLoaded>>;

/** How the warning starts when it never did: shortfalls() looks for it. */
const STILL_LOADING = "Google's page was still loading";

/** Wait for Google's page to finish loading, saying so: until then its buttons do nothing. */
const googleLoaded = (onProgress?: (status: string) => void): Promise<PageLoad> =>
  pageLoaded(document, {
    onWait: (ms) => onProgress?.(`Google's page is still loading (${seconds(ms)} s). A slow connection or VPN does this.`),
  });

/**
 * Read this page: open the overview's sources, then, when asked, each People
 * Also Ask answer, then parse. What the clicks came to and the markup cannot
 * say goes into the record's warnings.
 *
 * Nothing is clicked before the page has loaded. One that never does is still
 * clicked, in case only a picture is holding it up, with a shorter wait.
 */
async function collect(opts: {
  expandPaa?: boolean;
  includeRawHtml?: boolean;
  onProgress?: (status: string) => void;
  /** The wait for the page, when the caller has done it already. */
  page?: PageLoad;
}): Promise<SerpData> {
  const asked = googleInterstitial(document);
  if (asked) throw new Error(ASKED[asked]);
  const notes: string[] = [];

  const page = opts.page ?? (await googleLoaded(opts.onProgress));
  if (!page.loaded) notes.push(`${STILL_LOADING} after ${seconds(page.waitedMs)} s: its buttons may not have worked yet`);
  const takeMs = page.loaded ? 45000 : 10000;

  // From 2026-12-20 the overview draws three source cards until "Show all" is clicked; see parser/aiOverview.ts.
  opts.onProgress?.("Opening the overview's sources…");
  const sources = await openAllSources(document, { takeMs });

  const missing: { question: string; note: string }[] = [];
  if (opts.expandPaa) {
    // One question at a time, each waited for until its answer is in; see parser/paa.ts.
    await expandPAA(document, location.href, {
      takeMs,
      onProgress: (n, of) => opts.onProgress?.(`Question ${n} of ${of}: waiting for its answer…`),
      onAnswer: (o) => {
        const after = `after ${seconds(o.waitedMs)} s`;
        if (o.ignored) missing.push({ question: o.question, note: `clicked, and Google had not opened it ${after}` });
        else if (o.state === 'not loaded') missing.push({ question: o.question, note: `no answer ${after}` });
        else if (o.state === 'unavailable') notes.push(`People Also Ask "${o.question}": Google said it can't generate an answer right now`);
        else if (o.unfinished) notes.push(`People Also Ask "${o.question}": still being written after ${seconds(o.waitedMs)} s, read as it stood`);
      },
      onGiveUp: (left) => notes.push(`People Also Ask: Google's page stopped answering, so ${left} more were left closed`),
    });
  }
  const data = collectSerp(document, location.href, {
    includeRawHtml: opts.includeRawHtml !== false,
    notes,
  });
  // Said of the page as it was read: Google acts late on a click it held, and what had come by now is not missing.
  if (sources.state === 'not taken' && data.aiOverview?.showAll === 'closed') {
    data.diagnostics.warnings.push(`AI Overview: "Show all" was clicked and did not open, so ${data.aiOverview.sources.length} source cards were read`);
  }
  for (const { question, note } of missing) {
    if (!data.paa.some((p) => p.question === question && p.expanded)) {
      data.diagnostics.warnings.push(`People Also Ask "${question}": ${note}`);
    }
  }
  return data;
}

/** Store the capture, and tick off this search in the queue if it is there. */
async function save(data: SerpData): Promise<void> {
  const res = await chrome.runtime.sendMessage({ type: 'SAVE', data });
  if (!res?.ok) throw new Error(res?.error ?? 'The extension could not save this capture.');
  await updateItem(location.href, { status: 'done', serpId: data.id, at: data.collectedAt, note: undefined });
}

function summary(d: SerpData): string {
  const bits = [`${d.organicResults.length} organic`];
  const answered = d.paa.filter((p) => p.expanded).length;
  if (d.paa.length) bits.push(answered ? `${d.paa.length} PAA (${answered} answered)` : `${d.paa.length} PAA`);
  if (d.aiOverview?.present) bits.push(`AI Overview (${d.aiOverview.sources.length} sources)`);
  else if (d.aiOverview?.status === 'ai_mode_reply') bits.push('AI Mode reply');
  else if (d.aiOverview?.status === 'writing') bits.push('overview still loading');
  // Said here, because a queue run never opens the popup's diagnostics.
  if (d.diagnostics.warnings.some((w) => w.startsWith('snapshot cut'))) bits.push('snapshot cut');
  return `Saved · ${bits.join(' · ')}`;
}

/** Cheap counts for the popup, without building or storing a full record. */
function preview() {
  const d = collectSerp(document, location.href, { includeRawHtml: false });
  return {
    isSerp: onSerp(),
    query: d.metadata.query,
    organic: d.organicResults.length,
    paa: d.paa.length,
    features: d.serpFeatures.length,
    aiOverview: Boolean(d.aiOverview?.present),
    aiStatus: d.aiOverview?.status,
  };
}

chrome.runtime.onMessage.addListener((msg: ContentRequest, _sender, sendResponse) => {
  (async (): Promise<ContentResponse> => {
    if (msg.type === 'PING') {
      return { ok: true, type: 'PONG', isSerp: onSerp(), query: new URLSearchParams(location.search).get('q') ?? '' };
    }

    if (!onSerp()) {
      return { ok: false, code: 'NOT_SERP', error: "This page isn't a supported Google SERP." };
    }

    if (msg.type === 'PREVIEW') {
      const p = preview();
      return { ok: true, type: 'PREVIEW', ...p };
    }

    if (msg.type === 'COLLECT') {
      const data = await collect({ expandPaa: msg.expandPaa, includeRawHtml: msg.includeRawHtml });
      if (data.organicResults.length === 0) {
        return {
          ok: false,
          code: 'NO_RESULTS',
          error: 'No organic results detected. Google may have changed the SERP layout.',
        };
      }
      await save(data);
      return { ok: true, type: 'COLLECTED', data };
    }

    return { ok: false, code: 'FAILED', error: 'Unknown request.' };
  })()
    .then(sendResponse)
    .catch((err) =>
      sendResponse({ ok: false, code: 'FAILED', error: err instanceof Error ? err.message : String(err) }),
    );
  return true;
});

/* -------------------------------------------------------------- floating UI */

/** Read this page, the way the person's settings say, and store it. */
async function capture(ui: FloatingUI, page?: PageLoad): Promise<SerpData | null> {
  const settings = await getSettings();
  const data = await collect({
    ...settings,
    page,
    onProgress: (status) => ui.setStatus(status, 'busy'),
  });
  if (data.organicResults.length === 0) {
    ui.setStatus('No organic results found', 'error');
    return null;
  }
  await save(data);
  ui.setStatus(summary(data), 'ok');
  return data;
}

/**
 * Why a saved capture of a queued search still counts as failed, so Retry
 * failed takes it again; empty when it does not.
 */
function shortfalls(d: SerpData, expandPaa: boolean): string[] {
  const out: string[] = [];
  // Google never finished the overview in 30 s.
  if (d.aiOverview?.status === 'writing') out.push('AI Overview still loading');
  // Its "Show all" never opened: the sources are the first three cards.
  if (d.aiOverview?.showAll === 'closed') out.push(`AI Overview sources not opened (${d.aiOverview.sources.length} read)`);
  // Asked to open the answers, and not one came: 2026-12-20's capture, which stored none.
  const answered = d.paa.some((p) => p.expanded);
  if (expandPaa && d.paa.length && !answered) out.push('People Also Ask answers did not load');
  // Its scripts never came, and nothing opened: an overview may be missing too, so this one counts by itself.
  if (d.diagnostics.warnings.some((w) => w.startsWith(STILL_LOADING)) && !answered && d.aiOverview?.showAll !== 'opened') {
    out.unshift(`${STILL_LOADING}, so check the connection or VPN`);
  }
  return out;
}

/**
 * The page a Next click opened: wait for it to settle, then capture it.
 *
 * Only a search the queue opened moments ago (store.ts, takePending). Any other
 * visit, a reload of this one included, waits for Collect as before.
 */
async function captureQueued(ui: FloatingUI): Promise<void> {
  const pending = await takePending(location.href);
  if (!pending) return;
  ui.setBusy(true);
  try {
    // Loaded first: the overview and the answers are Google's scripts' work, and a page without them only looks settled.
    const page = await googleLoaded((status) => ui.setStatus(status, 'busy'));
    ui.setStatus('Waiting for the page to finish…', 'busy');
    await pageSettled(document);
    const { expandPaa } = await getSettings();
    const data = await capture(ui, page);
    const short = data ? shortfalls(data, expandPaa) : [];
    if (!data) await updateItem(pending.url, { status: 'failed', note: 'no organic results', at: new Date().toISOString() });
    else if (short.length) {
      // Saved, and kept: the retry is a second capture beside it, not a replacement.
      await updateItem(pending.url, { status: 'failed', note: short.join('; '), serpId: data.id, at: data.collectedAt });
      ui.setStatus(`${summary(data)} · ${short.join('; ')} · marked failed, retry it`, 'error');
    }
  } catch (err) {
    const note = err instanceof Error ? err.message : String(err);
    await updateItem(pending.url, { status: 'failed', note, at: new Date().toISOString() });
    ui.setStatus(note, 'error');
  } finally {
    ui.setBusy(false);
  }
}

if (onSerp()) {
  const ui = mountFloatingButton({
    onCollect: async () => {
      ui.setStatus('Reading page…', 'busy');
      try {
        const data = await capture(ui);
        const short = data ? shortfalls(data, (await getSettings()).expandPaa) : [];
        if (data && short.length) ui.setStatus(`${summary(data)} · ${short.join('; ')} · press Collect again`, 'error');
      } catch (err) {
        ui.setStatus(err instanceof Error ? err.message : 'Collection failed', 'error');
      }
    },
    onNext: async () => {
      const item = await openNext((url) => location.assign(url));
      ui.setStatus(item ? `Opening “${item.query}”…` : 'Queue finished', item ? 'busy' : 'ok');
    },
    onSkip: async () => {
      const item = nextItem(await getQueue());
      if (item) await updateItem(item.url, { status: 'skipped', at: new Date().toISOString() });
    },
  });

  const showQueue = (q: Queue | null) => ui.setQueue(q ? { ...progress(q), next: nextItem(q)?.query } : null);
  void getQueue().then(showQueue);
  onQueueChange(showQueue);
  void captureQueued(ui);

  // Keep PAA counts fresh if Google lazy-loads more of them after first paint.
  const observer = new MutationObserver(() => {
    /* presence-only; the read happens on click, so nothing to do per mutation */
  });
  observer.observe(document.documentElement, { childList: true, subtree: false });
}

export { parsePAA };
