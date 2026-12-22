/**
 * Google's map pack as served from 2026-12-22.
 *
 * The fixture is trimmed from two real captures of that morning (gl=us, hl=en,
 * pws=0, desktop): the pack of "dentist phoenix az", one sponsored listing and
 * three others, with the page's first two results; and the business card that
 * a People Also Ask answer drew on "med spa los angeles ca". Scripts, images,
 * the map and tracking parameters are cut. Names, ratings, attributes and
 * nesting are Google's.
 *
 * None of the four markers used until then is on it, so parser 1.5.4 reported
 * no pack on seven local searches that had one.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

import { collectSerp } from './.parser.mjs';

const URL_LOCAL = 'https://www.google.com/search?q=dentist%20phoenix%20az&gl=us&hl=en&pws=0';
const HTML = readFileSync('test/fixtures/page-2026-12-22-map-pack.html', 'utf8');
const OLD = 'div[data-rc_ludocids], div.rllt__details, div[jscontroller="J7Ku5b"], #lu_map';
const TILE = '[data-ssid="lcl-place-tile"]';
const MORE = 'a[href*="udm=local"][href*="lsack="]';

const load = () => parseHTML(HTML).document;
const hasPack = (doc) => collectSerp(doc, URL_LOCAL, { includeRawHtml: false }).serpFeatures.includes('local_pack');
const removeAll = (doc, sel) => doc.querySelectorAll(sel).forEach((e) => e.remove());

test('12-22: the redrawn map pack is detected, and none of its listings is an organic result', () => {
  const doc = load();
  assert.equal(doc.querySelectorAll(OLD).length, 0, 'the fixture is the new markup only');
  assert.equal(doc.querySelectorAll(TILE).length, 4);
  const d = collectSerp(doc, URL_LOCAL, { includeRawHtml: false });
  assert.ok(d.serpFeatures.includes('local_pack'));
  assert.equal(d.diagnostics.localPack, 'detected');
  const names = [...doc.querySelectorAll(`${TILE} span[role="heading"]`)].map((e) => e.textContent.trim());
  assert.ok(names.includes('Swiss Biologic Dentistry') && names.includes('Life Smiles Dental Care'));
  assert.equal(d.organicResults.length, 2);
  assert.ok(!d.organicResults.some((r) => names.includes(r.title)));
});

test('12-22: the listings and the "More places" link each mark the pack without the other', () => {
  const noLink = load();
  removeAll(noLink, MORE);
  assert.ok(hasPack(noLink), 'the listings alone');
  const noTiles = load();
  removeAll(noTiles, TILE);
  assert.ok(hasPack(noTiles), 'the link alone');
});

test('12-22: a business card inside an AI answer is not a map pack', () => {
  const doc = load();
  removeAll(doc, '[jsmodel="QPRQHf"]');
  assert.match(doc.querySelector('div.related-question-pair').textContent, /Beverly Wilshire.*4\.7/s, 'the card is still there');
  assert.ok(!hasPack(doc));
});

test('12-22: pack markup drawn inside an AI Overview is the overview\'s, not a map pack', () => {
  const doc = load();
  const overview = doc.createElement('div');
  overview.className = 'YzCcne';
  const pack = doc.querySelector('[jsmodel="QPRQHf"]');
  pack.replaceWith(overview);
  overview.append(pack);
  assert.equal(doc.querySelectorAll(`div.YzCcne ${TILE}`).length, 4);
  assert.ok(!hasPack(doc));
});
