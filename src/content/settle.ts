/**
 * Wait for the results column to stop changing.
 *
 * An AI Overview streams in after the page loads, and a capture taken
 * mid-stream keeps half of it. A person waits for that by eye before pressing
 * Collect; a capture that starts itself has to wait the same way. Quiet means
 * no change in the column for `quietMs`, never sooner than `minMs`, and a page
 * that never goes quiet costs at most `maxMs`.
 *
 * Quiet is not finished while Google shows its "Thinking" line: the column
 * holds still while it thinks a little longer, and three queue captures on
 * 2026-11-03 were taken in that pause (aiOverview.ts, overviewWriting). So the
 * wait goes on while that line shows, up to `writingMaxMs`. A capture taken
 * after that records the overview as still being written.
 */
import { overviewWriting } from '../parser/aiOverview';
import { SNAPSHOT_ROOTS } from '../parser/selectors';
import { pick } from '../parser/utils';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait for the page's load event, up to `maxMs`.
 *
 * Google's buttons do nothing until its scripts arrive: a click before that is
 * held and acted on once they do. On 2026-12-22, over a VPN at about 100 KB/s,
 * the queue's captures began while the tab was still loading. "session vs jwt
 * authentication" was served at 07:04:54 and its first question opened at
 * 07:05:49; "express google oauth" was still loading 67 s in, when the reader
 * had given up on its answers. Quiet is no sign of it: a results column whose
 * scripts are still on the way holds perfectly still. `onWait` is told how
 * long it has been, so the person sees why nothing is happening.
 */
export async function pageLoaded(
  doc: Document,
  { maxMs = 120000, onWait }: { maxMs?: number; onWait?: (waitedMs: number) => void } = {},
): Promise<{ loaded: boolean; waitedMs: number }> {
  const start = Date.now();
  for (;;) {
    const waitedMs = Date.now() - start;
    if (doc.readyState === 'complete') return { loaded: true, waitedMs };
    if (waitedMs >= maxMs) return { loaded: false, waitedMs };
    onWait?.(waitedMs);
    await sleep(Math.min(500, maxMs - waitedMs));
  }
}

export async function pageSettled(
  doc: Document,
  { minMs = 2500, quietMs = 1500, maxMs = 15000, writingMaxMs = 30000 } = {},
): Promise<void> {
  const root = pick(doc, SNAPSHOT_ROOTS) ?? doc.body;
  const start = Date.now();
  let last = start;
  const observer = new MutationObserver(() => {
    last = Date.now();
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  try {
    for (;;) {
      await sleep(250);
      const now = Date.now();
      const writing = overviewWriting(doc);
      if (now - start >= minMs && now - last >= quietMs && !writing) return;
      if (now - start >= (writing ? writingMaxMs : maxMs)) return;
    }
  } finally {
    observer.disconnect();
  }
}
