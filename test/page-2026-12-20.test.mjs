/**
 * Google's results page as served from 2026-12-20.
 *
 * The fixture is the results column of a real capture: "llms txt", gl=us,
 * hl=en, pws=0, desktop, 2026-12-20 06:09 UTC, from the owner's queue run. On
 * it the overview draws three source cards and a "Show all" control that loads
 * the rest, and every People Also Ask region holds Google's loading skeleton:
 * a "Generating" bar and two hidden placeholder lines, which parser 1.4.2 read
 * as the answer to all 80 questions of that morning and so opened none.
 *
 * linkedom runs no Google script, so a click opens nothing by itself. Each
 * test stands in for Google: a click on the control adds cards, a click on a
 * question draws an answer into its region after a delay, as the live page
 * does after the click.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseHTML } from 'linkedom';

import { collectSerp, expandPAA, googleInterstitial, openAllSources } from './.parser.mjs';

const URL_LLMS = 'https://www.google.com/search?q=llms%20txt&gl=us&hl=en&pws=0';
const HTML = readFileSync('test/fixtures/page-2026-12-20-llms-txt.html', 'utf8');
const QUESTIONS = [
  'What is an LLMs.txt file?',
  'Is LLMs.txt still used?',
  'Does LLMs.txt actually work?',
  'How to make an LLMs.txt file?',
];
// A loaded AI answer, as Google draws one: the rendered first answer of the 2026-11-02 capture, sources on forbes.com.
const LOADED = (() => {
  const { document } = parseHTML(readFileSync('test/fixtures/paa-2026-11-02-geo-vs-seo.html', 'utf8'));
  const first = document.querySelector('div.cUnQKe [aria-expanded]');
  return document.getElementById(first.getAttribute('aria-controls')).innerHTML;
})();

const load = () => parseHTML(HTML).document;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (doc) => collectSerp(doc, URL_LLMS, { includeRawHtml: false });
const control = (doc) => doc.querySelector('div.lDiRL [role="button"]');
const toggles = (doc) => [...doc.querySelectorAll('div.cUnQKe [aria-expanded]')];
const regionOf = (doc, t) => doc.getElementById(t.getAttribute('aria-controls'));

/**
 * Every click on the page, in order, by name: the question's index, 'show all'
 * for the overview's control, else the tag. Names, because a failing
 * deepEqual of linkedom elements prints the whole page and never finishes.
 */
function recordClicks(doc) {
  const clicks = [];
  const qs = toggles(doc);
  const ctl = control(doc);
  doc.addEventListener(
    'click',
    (e) => clicks.push(e.target === ctl ? 'show all' : qs.includes(e.target) ? qs.indexOf(e.target) : e.target.tagName),
    true,
  );
  return clicks;
}

/** Google's Show all: open the control and, when asked, draw `more` cards after `afterMs`. */
function showAllLoads(doc, { more = 0, afterMs = 0, opens = true } = {}) {
  const list = doc.querySelector('ul.hJYS7c');
  const card = list.querySelector('li.Ioqnib');
  doc.addEventListener('click', (e) => {
    if (e.target !== control(doc)) return;
    if (opens) e.target.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      for (let i = 0; i < more; i++) {
        const c = card.cloneNode(true);
        c.querySelector('a').setAttribute('href', `/goto?url=CAESextra${i}`);
        list.append(c);
      }
    }, afterMs);
  });
}

test('12-20: the overview shows three cards and a closed Show all, and the record says so', () => {
  const { aiOverview } = read(load());
  assert.equal(aiOverview.present, true);
  assert.deepEqual(aiOverview.sources.map((s) => s.domain), ['llmstxt.org', 'developer.chrome.com', 'ahrefs.com']);
  assert.equal(aiOverview.showAll, 'closed', 'a reading of three cards must say the list was never opened');
});

test('12-20: Show all is clicked once, on the overview\'s own control, and the cards it loads are read', async () => {
  const doc = load();
  const clicks = recordClicks(doc);
  showAllLoads(doc, { more: 6, afterMs: 150 });

  const outcome = await openAllSources(doc, { delayMs: 0, quietMs: 200, graceMs: 2000, timeoutMs: 3000 });

  assert.deepEqual(outcome, { state: 'opened', before: 3, after: 9 });
  assert.deepEqual(clicks, ['show all'], 'clicked something other than the overview\'s Show all, once');
  const { aiOverview } = read(doc);
  assert.equal(aiOverview.sources.length, 9);
  assert.equal(aiOverview.showAll, 'opened');

  // Open already, by the person or a capture before: a click would close it, so none is made.
  assert.deepEqual(await openAllSources(doc, { delayMs: 0 }), { state: 'already open', before: 9, after: 9 });
  assert.equal(clicks.length, 1);
});

test('12-20: a Show all that opens with no card added, or never opens, is said as such', async () => {
  // 12-17's page: the control was there with every card drawn already.
  const drawn = load();
  showAllLoads(drawn, { more: 0 });
  assert.deepEqual(await openAllSources(drawn, { delayMs: 0, graceMs: 300, timeoutMs: 2000 }), {
    state: 'no more',
    before: 3,
    after: 3,
  });

  const ignored = load();
  assert.deepEqual(await openAllSources(ignored, { delayMs: 0, graceMs: 100, timeoutMs: 400, takeMs: 400 }), {
    state: 'not taken',
    before: 3,
    after: 3,
  });
  assert.equal(read(ignored).aiOverview.showAll, 'closed');
});

test('12-20: a Show all inside People Also Ask is never the overview\'s, and is never clicked', async () => {
  const doc = load();
  // An opened answer drawn by the same component, cards and control included.
  const region = regionOf(doc, toggles(doc)[0]);
  region.innerHTML = `<div class="YzCcne"><ul class="hJYS7c">${doc.querySelector('li.Ioqnib').outerHTML}</ul>${
    doc.querySelector('div.lDiRL').outerHTML
  }</div>`;
  const inPAA = region.querySelector('div.lDiRL [role="button"]');
  const clicks = recordClicks(doc);
  // And the overview without its own.
  control(doc).closest('div.lDiRL').remove();

  assert.equal((await openAllSources(doc, { delayMs: 0 })).state, 'none');
  assert.deepEqual(clicks, []);
  assert.equal(inPAA.getAttribute('aria-expanded'), 'false');
  assert.equal(read(doc).aiOverview.showAll, undefined);
});

test('12-20: a region holding only Google\'s skeleton has no answer, and its placeholder is not one', () => {
  const { paa, diagnostics } = read(load());
  assert.deepEqual(paa.map((p) => p.question), QUESTIONS);
  for (const p of paa) {
    assert.equal(p.answer, undefined, `"${p.question}" read the hidden placeholder as its answer`);
    assert.equal(p.expanded, false);
    assert.equal(p.answerStatus, 'not loaded');
    assert.equal(p.sourceUrl, undefined);
  }
  assert.equal(diagnostics.parserVersion, '1.5.8');
});

test('12-20: each question is opened in turn, and the next only once its answer is in', async () => {
  const doc = load();
  const ts = toggles(doc);
  const clicks = recordClicks(doc);
  const landed = [];
  const clickedAt = [];
  // Google: the skeleton stays for 250 ms after the click, then the answer replaces it.
  doc.addEventListener('click', (e) => {
    const t = e.target;
    if (!ts.includes(t)) return;
    clickedAt.push(Date.now());
    t.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      regionOf(doc, t).innerHTML = LOADED;
      landed.push(Date.now());
    }, 250);
  });
  const outcomes = [];

  const paa = await expandPAA(doc, URL_LLMS, {
    delayMs: 0,
    quietMs: 150,
    timeoutMs: 3000,
    onAnswer: (o) => outcomes.push(o),
  });

  assert.deepEqual(clicks, [0, 1, 2, 3], 'every question opened, once, in order: the skeleton is not an answer');
  for (let i = 1; i < ts.length; i++) assert.ok(clickedAt[i] >= landed[i - 1], `question ${i + 1} opened before answer ${i} landed`);
  assert.deepEqual(outcomes.map((o) => [o.question, o.state]), QUESTIONS.map((q) => [q, 'answered']));
  assert.ok(outcomes.every((o) => o.waitedMs >= 250 && !o.unfinished));
  for (const p of paa) {
    assert.equal(p.expanded, true);
    assert.equal(p.answerStatus, 'answered');
    assert.match(p.answer, /^No, GEO \(Generative Engine Optimization\) is not replacing SEO/);
    assert.equal(p.sourceDomain, 'forbes.com');
  }
});

test('12-20: an answer Google refuses is unavailable, one that never comes is not loaded, and two of those stop the pass', async () => {
  const doc = load();
  const ts = toggles(doc);
  const clicks = recordClicks(doc);
  // Google: the first question shows "Can't generate an AI overview right now"; the others open and never load.
  doc.addEventListener('click', (e) => {
    const t = e.target;
    if (!ts.includes(t)) return;
    t.setAttribute('aria-expanded', 'true');
    if (t !== ts[0]) return;
    const region = regionOf(doc, t);
    region.querySelector('[role="progressbar"]').remove();
    region.querySelector('span[jsname="L1sC6e"]').removeAttribute('style');
  });
  const outcomes = [];
  let left = null;

  const paa = await expandPAA(doc, URL_LLMS, {
    delayMs: 0,
    quietMs: 100,
    timeoutMs: 300,
    onAnswer: (o) => outcomes.push(o),
    onGiveUp: (n) => (left = n),
  });

  assert.deepEqual(clicks, [0, 1, 2], 'after two answers in a row never loaded, the last question is left closed');
  assert.deepEqual(outcomes.map((o) => o.state), ['unavailable', 'not loaded', 'not loaded']);
  assert.ok(outcomes[1].waitedMs >= 300, 'a question that never loads is waited for the full timeout');
  assert.equal(left, 1);
  assert.deepEqual(paa.map((p) => p.answerStatus), ['unavailable', 'not loaded', 'not loaded', 'not loaded']);
  for (const p of paa) {
    assert.equal(p.answer, undefined, 'Google\'s placeholder stored as an answer');
    assert.equal(p.expanded, false);
  }
});

test('12-20: Google\'s controls under the overview are not its text, its disclaimer is, and the page keeps both', () => {
  const doc = load();
  const { aiOverview } = read(doc);
  assert.match(aiOverview.text, /^AI Overview ?llms\.txt is a proposed Markdown file/);
  for (const ui of ['Copied to clipboard', 'Good response', 'About this response', 'Show all', 'Show less', 'Show more', 'My Ad Center', 'Add files, tools', 'Microphone', 'Ask about']) {
    assert.ok(!aiOverview.text.includes(ui), `the overview's text carries Google's "${ui}"`);
  }
  assert.equal(aiOverview.status, 'rendered');
  assert.equal(aiOverview.sources.length, 3);
  // Read from a copy: the page still has its bar, and its Show all to click.
  assert.ok(doc.querySelector('[data-xid="Gd7Hsc"]'));
  assert.ok(control(doc));

  // The bar's first row holds Google's disclaimer when there is one (empty on this page), and it is read.
  const noted = load();
  noted.querySelector('[data-xid="Gd7Hsc"] > div > :first-child').textContent = 'AI can make mistakes, so double-check responses';
  assert.ok(read(noted).aiOverview.text.includes('AI can make mistakes, so double-check responses'));
});

test('12-20: an answer\'s text stops where Google\'s bar under it starts', () => {
  // Every answer of the 07:10 live capture carried the bar the overview has here: copy, share, good and bad response, more.
  const answers = (withBar) => {
    const doc = load();
    const bar = doc.querySelector('[data-xid="Gd7Hsc"]').outerHTML;
    for (const t of toggles(doc)) {
      t.setAttribute('aria-expanded', 'true');
      const region = regionOf(doc, t);
      region.innerHTML = LOADED;
      if (!withBar) continue;
      region.querySelector('[data-xid="VpUvz"]').insertAdjacentHTML('afterend', bar);
      assert.ok(region.querySelector('div[data-subtree="aimc"] [data-xid="Gd7Hsc"]'), 'the bar sits inside the answer, as Google draws it');
    }
    return read(doc).paa;
  };
  const plain = answers(false);
  const barred = answers(true);
  assert.equal(barred.length, QUESTIONS.length);
  for (let i = 0; i < barred.length; i++) {
    assert.ok(!barred[i].answer.includes('Good response'), `"${barred[i].question}" carries Google's bar`);
    assert.equal(barred[i].answer, plain[i].answer);
    assert.equal(barred[i].answerStatus, 'answered');
    assert.equal(barred[i].sourceDomain, 'forbes.com');
  }
});

test('12-20: Google\'s labels around an answer are not its text, and the words it highlights are', () => {
  // As on the live 12-20 page at 10:10: the conversation's header above the overview (a Back button, its h1, the
  // asker's turn), "AI Mode replied:" over each answer (already in LOADED), and screen-reader marks around the
  // words Google highlights.
  const HEADER =
    '<div class="zZpxe"><div style="display:contents"><div class="VzmYyc" data-overlay="">' +
    '<button class="HX1saf" aria-label="Back" type="button"><span class="WnB8Mc">Back</span></button></div></div>' +
    '<div jsname="wEmGkc" class="kRj4Sb"><h1 class="bNg8Rb">AI Mode Conversation</h1></div>' +
    '<div jsname="DN6end" class="Tbs9td"><div class="L4dlbc"><div jsname="mftmNd" class="uXz5We">' +
    '<span aria-level="2" role="heading"><span class="V8fWH">You said: llms txt</span>' +
    '<span jsname="bBnnxd" aria-hidden="true">llms txt</span></span></div></div></div></div>';
  const LEAD = 'GEO (Generative Engine Optimization)';
  const marker = (s) => `<span class="iMqumd lrmywc" data-skip-highlighting=""> [Highlight ${s}] </span>`;
  const open = (labelled) => {
    const doc = load();
    if (labelled) {
      const label = [...doc.querySelectorAll('[role="heading"]')].find(
        (el) => el.textContent.trim() === 'AI Overview' && !el.closest('div.cUnQKe'),
      );
      label.insertAdjacentHTML('beforebegin', HEADER);
    }
    for (const t of toggles(doc)) {
      t.setAttribute('aria-expanded', 'true');
      const region = regionOf(doc, t);
      region.innerHTML = LOADED;
      if (!labelled) continue;
      const lead = [...region.querySelectorAll('strong')].find((s) => s.textContent === LEAD);
      const mark = doc.createElement('mark');
      lead.replaceWith(mark);
      mark.innerHTML = marker('start') + marker('end');
      mark.insertBefore(lead, mark.lastChild);
    }
    return doc;
  };
  const plain = read(open(false));
  const doc = open(true);
  const { aiOverview, paa } = read(doc);

  assert.equal(aiOverview.text, plain.aiOverview.text);
  assert.match(aiOverview.text, /^AI Overview ?llms\.txt is a proposed Markdown file/);
  for (const l of ['AI Mode Conversation', 'You said', 'AI Mode replied']) {
    assert.ok(!aiOverview.text.includes(l), `the overview's text carries Google's "${l}"`);
  }
  assert.equal(aiOverview.status, 'rendered');
  assert.equal(aiOverview.sources.length, 3);
  assert.equal(aiOverview.heading, 'AI Mode Conversation', 'the heading field still reads the h1');

  assert.equal(paa.length, QUESTIONS.length);
  for (let i = 0; i < paa.length; i++) {
    assert.equal(paa[i].answer, plain.paa[i].answer, `"${paa[i].question}" reads differently with Google's labels`);
    assert.match(paa[i].answer, /^No, GEO \(Generative Engine Optimization\) is not replacing SEO/);
    assert.ok(!/Highlight|AI Mode repl/.test(paa[i].answer));
    assert.equal(paa[i].answerStatus, 'answered');
    assert.equal(paa[i].sourceDomain, 'forbes.com');
  }
  // Read from a copy: the page keeps every label.
  assert.ok(doc.querySelector('[jsname="wEmGkc"] h1') && doc.querySelector('[jsname="DN6end"]'));
  assert.ok(doc.querySelector('button[aria-label="Back"]'));
  assert.equal(doc.querySelectorAll('h3[data-ignore-copy]').length, QUESTIONS.length + 1, 'one over the overview, one over each answer');
  assert.equal(doc.querySelectorAll('mark > [data-skip-highlighting]').length, 2 * QUESTIONS.length);
});

test('12-20: the conversation\'s header comes out alone, never with an answer drawn beside it', () => {
  const plain = read(load()).aiOverview;
  const doc = load();
  // The h1 put straight into the overview's turn: its parent there holds the answer, which must stay.
  const turn = doc.querySelector('div[data-subtree="aimc"]').parentElement;
  turn.insertAdjacentHTML('afterbegin', '<div jsname="wEmGkc" class="kRj4Sb"><h1 class="bNg8Rb">AI Mode Conversation</h1></div>');
  const { aiOverview } = read(doc);
  assert.equal(aiOverview.text, plain.text);
  assert.equal(aiOverview.status, 'rendered');
  assert.equal(aiOverview.sources.length, plain.sources.length);
});

test('12-20: a code block in an answer keeps its code, not its label, caution line or copy button', () => {
  // As drawn under "How to make an LLMs.txt file?" on the 07:10 and 10:27 captures.
  const CODE = '# Example Company\n&gt; Example Company provides cloud-based analytics tools for software teams.';
  const BLOCK =
    '<div data-bfc="" class="WYczDe"><div class="BpxUDf aiModeUiCodeBlock__Container"><div>' +
    '<div class="rq1a2" data-animation-atomic="true"><div class="a2TNg"><div class="GlO4G">markdown</div></div>' +
    `<div class="PGvq2d" dir="ltr"><pre><code>${CODE}</code></pre></div></div>` +
    '<div class="iMHp6c" data-animation-atomic="true"><div class="ZIumpf">Use code with caution.</div>' +
    '<div class="YHsVn"><span><div><button class="FTsWP RmjGdc IsqrXb" aria-label="Copy code text to clipboard.">' +
    '<span class="I36Cje" aria-hidden="true"></span></button><div class="ypuoue"></div></div></span>' +
    '<div data-xid="" class="tHaXU eksFZe" aria-hidden="false"><div class="LGKDTe BQmez" aria-hidden="true">' +
    '<div class="Xg7lfd"></div><div class="xYn6Gf">Copy code text to clipboard.</div></div></div></div></div>' +
    '</div></div></div>';
  const open = (withCode) => {
    const doc = load();
    for (const t of toggles(doc)) {
      t.setAttribute('aria-expanded', 'true');
      const region = regionOf(doc, t);
      region.innerHTML = LOADED;
      if (withCode) region.querySelector('[data-xid="VpUvz"]').insertAdjacentHTML('beforeend', BLOCK);
    }
    return doc;
  };
  const plain = read(open(false)).paa;
  const doc = open(true);
  const coded = read(doc).paa;
  for (let i = 0; i < coded.length; i++) {
    const a = coded[i].answer;
    assert.ok(a.includes('# Example Company'), `"${coded[i].question}" lost its code`);
    assert.ok(a.includes('> Example Company provides cloud-based analytics tools for software teams.'));
    for (const ui of ['markdown#', 'Use code with caution', 'Copy code text to clipboard']) {
      assert.ok(!a.includes(ui), `"${coded[i].question}" carries Google's "${ui}"`);
    }
    // Nothing else moves: the answer is the plain one with the code in it.
    assert.equal(a.replace(/# Example Company.*software teams\./s, ''), plain[i].answer);
    assert.equal(coded[i].answerStatus, 'answered');
    assert.equal(coded[i].sourceDomain, 'forbes.com');
  }
  // Read from a copy: the page keeps the block whole.
  assert.equal(doc.querySelectorAll('button[aria-label="Copy code text to clipboard."]').length, QUESTIONS.length);
});

test('12-20: answers drawn with the overview\'s own label do not turn a reply in the slot into an overview', () => {
  const doc = load();
  // The slot without its own label: an AI Mode reply ("AI Mode replied:" is in it).
  for (const el of doc.querySelectorAll('[role="heading"]')) {
    if (el.textContent.trim() === 'AI Overview' && !el.closest('div.cUnQKe')) el.remove();
  }
  assert.equal(read(doc).aiOverview.status, 'ai_mode_reply');
  // Opened answers carry a visible "AI Overview" label each, as on 2026-12-17's pages.
  for (const t of toggles(doc)) {
    regionOf(doc, t).innerHTML = `<div class="Fzsovc" role="heading">AI Overview</div>${LOADED}`;
  }
  assert.equal(read(doc).aiOverview.status, 'ai_mode_reply');
});

test('the reader stops on Google\'s consent page and its CAPTCHA, and on nothing else', () => {
  assert.equal(googleInterstitial(load()), null);
  for (const f of readdirSync('test/fixtures').filter((f) => f.endsWith('.html'))) {
    assert.equal(googleInterstitial(parseHTML(readFileSync(`test/fixtures/${f}`, 'utf8')).document), null, f);
  }

  const consent = load();
  consent.body.insertAdjacentHTML(
    'beforeend',
    '<div role="dialog" aria-modal="true"><h1>Before you continue to Google</h1><button>Accept all</button></div>',
  );
  assert.equal(googleInterstitial(consent), 'consent');
  consent.querySelector('[role="dialog"]').setAttribute('style', 'display:none');
  assert.equal(googleInterstitial(consent), null, 'a hidden dialog is not in front of anything');

  // Google's /sorry/ page, as the browser pane met it on 2026-12-20 06:40 UTC.
  const { document: sorry } = parseHTML(
    '<html><body><form id="captcha-form" action="index"><div id="recaptcha"></div></form>' +
      '<div>Our systems have detected unusual traffic from your computer network. This page checks to see if it\'s really you sending the requests, and not a robot.</div></body></html>',
  );
  assert.equal(googleInterstitial(sorry), 'captcha');
});
