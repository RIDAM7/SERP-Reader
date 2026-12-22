/**
 * Google's page while its scripts are still on the way.
 *
 * Until they arrive its buttons do nothing: a click is held, and acted on when
 * they do. On 2026-12-22, over a slow VPN, the queue captured "express google
 * oauth" with none of its four answers and "session vs jwt authentication"
 * with a warning for an answer that had come: the second page's scripts took 55 s,
 * the first's more than the 67 s the reader gave it.
 *
 * The fixture is the 2026-12-20 page. Each test stands in for Google and holds
 * the clicks for a while, longer than the wait for an answer.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

import { expandPAA, openAllSources } from './.parser.mjs';
import { pageLoaded } from './.queue/content/settle.mjs';

const URL_LLMS = 'https://www.google.com/search?q=llms%20txt&gl=us&hl=en&pws=0';
const HTML = readFileSync('test/fixtures/page-2026-12-20-llms-txt.html', 'utf8');
const LOADED = (() => {
  const { document } = parseHTML(readFileSync('test/fixtures/paa-2026-11-02-geo-vs-seo.html', 'utf8'));
  return document.getElementById(document.querySelector('div.cUnQKe [aria-expanded]').getAttribute('aria-controls')).innerHTML;
})();

const load = () => parseHTML(HTML).document;
const toggles = (doc) => [...doc.querySelectorAll('div.cUnQKe [aria-expanded]')];

/** Google: clicks are held until `readyMs`, then each toggles its control; `act` draws what that opens. */
function holdClicks(doc, readyMs, act) {
  const clicks = [];
  let held = [];
  let ready = false;
  const run = (el) => {
    const open = el.getAttribute('aria-expanded') !== 'true';
    el.setAttribute('aria-expanded', String(open));
    if (open) act(el);
  };
  doc.addEventListener('click', (e) => {
    clicks.push(e.target);
    if (ready) run(e.target);
    else held.push(e.target);
  });
  if (readyMs !== undefined) {
    setTimeout(() => {
      ready = true;
      held.forEach(run);
      held = [];
    }, readyMs);
  }
  return clicks;
}

const answer = (doc) => (t) =>
  setTimeout(() => (doc.getElementById(t.getAttribute('aria-controls')).innerHTML = LOADED), 60);

test('the page is waited for until its load event, and no longer than asked', async () => {
  const doc = { readyState: 'interactive' };
  const waits = [];
  setTimeout(() => (doc.readyState = 'complete'), 700);
  const done = await pageLoaded(doc, { maxMs: 5000, onWait: (ms) => waits.push(ms) });
  assert.equal(done.loaded, true);
  assert.ok(done.waitedMs >= 690 && done.waitedMs < 3000, `waited ${done.waitedMs} ms`);
  assert.ok(waits.length >= 2, 'the person is told the page is still loading');

  const told = [];
  assert.deepEqual(await pageLoaded({ readyState: 'complete' }, { onWait: (ms) => told.push(ms) }), { loaded: true, waitedMs: 0 });
  assert.deepEqual(told, [], 'a loaded page costs nothing and says nothing');

  const never = await pageLoaded({ readyState: 'interactive' }, { maxMs: 300 });
  assert.equal(never.loaded, false);
  assert.ok(never.waitedMs >= 300);
});

test('a click Google holds is waited for, not repeated and not taken for a missing answer', async () => {
  const doc = load();
  const ts = toggles(doc);
  const clicks = holdClicks(doc, 600, answer(doc));
  const outcomes = [];

  const paa = await expandPAA(doc, URL_LLMS, {
    delayMs: 0,
    quietMs: 50,
    timeoutMs: 400,
    takeMs: 5000,
    onAnswer: (o) => outcomes.push(o),
    onGiveUp: () => assert.fail('gave up on a page that was only slow'),
  });

  assert.equal(clicks.length, 4);
  clicks.forEach((t, i) => assert.ok(t === ts[i], `click ${i + 1} was not question ${i + 1}`));
  assert.deepEqual(outcomes.map((o) => o.state), ['answered', 'answered', 'answered', 'answered']);
  assert.ok(outcomes[0].waitedMs >= 590, 'the first answer came after the clicks were let go');
  assert.ok(ts.every((t) => t.getAttribute('aria-expanded') === 'true'), 'a second click would have closed one');
  assert.ok(paa.every((p) => p.expanded && p.answerStatus === 'answered'));
});

test('a page that never acts on a click gets one, and the pass says so and stops', async () => {
  const doc = load();
  const ts = toggles(doc);
  const clicks = holdClicks(doc, undefined, () => {});
  const outcomes = [];
  let left;

  const paa = await expandPAA(doc, URL_LLMS, {
    delayMs: 0,
    quietMs: 50,
    timeoutMs: 100,
    takeMs: 400,
    onAnswer: (o) => outcomes.push(o),
    onGiveUp: (n) => (left = n),
  });

  assert.ok(clicks.length === 1 && clicks[0] === ts[0], `${clicks.length} clicks piled up on a page that takes none`);
  assert.deepEqual(outcomes.map((o) => [o.state, o.ignored]), [['not loaded', true]]);
  assert.ok(outcomes[0].waitedMs >= 400);
  assert.equal(left, 3);
  assert.ok(paa.every((p) => !p.expanded && p.answerStatus === 'not loaded'));
});

test('a held Show all is waited for, and the cards it loads are counted', async () => {
  const doc = load();
  const list = doc.querySelector('ul.hJYS7c');
  const clicks = holdClicks(doc, 600, () =>
    setTimeout(() => {
      for (let i = 0; i < 6; i++) list.append(list.querySelector('li.Ioqnib').cloneNode(true));
    }, 60),
  );
  const outcome = await openAllSources(doc, { delayMs: 0, quietMs: 50, graceMs: 300, timeoutMs: 400, takeMs: 5000 });
  assert.deepEqual(outcome, { state: 'opened', before: 3, after: 9 });
  assert.equal(clicks.length, 1);
});
