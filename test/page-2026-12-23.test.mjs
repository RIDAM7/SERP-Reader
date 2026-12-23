/**
 * Google's hotel box and hotel carousel, as served on 2026-12-23.
 *
 * Both fixtures are trimmed from real captures of that morning (gl=us, hl=en,
 * pws=0, desktop). Scripts, images and tracking parameters are cut. Names,
 * ratings, attributes and nesting are Google's.
 *
 *   hotel-box        "boutique hotels houston tx": three hotels, "More hotels",
 *                    the map, and the first two results. Parser 1.5.7 reported
 *                    no feature for it.
 *   hotel-carousel   "seo hotel website": hotels in Machakos under the results,
 *                    each card a search.google.com/local/ link. Parser 1.5.7
 *                    counted 14 of them as organic results. Beside them, the
 *                    reviews line of one hotel's own panel, whose link looks
 *                    like the box's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';

import { collectSerp } from './.parser.mjs';

const BOX = readFileSync('test/fixtures/page-2026-12-23-hotel-box.html', 'utf8');
const CAROUSEL = readFileSync('test/fixtures/page-2026-12-23-hotel-carousel.html', 'utf8');
const URL_BOX = 'https://www.google.com/search?q=boutique%20hotels%20houston%20tx&gl=us&hl=en&pws=0';
const URL_CAROUSEL = 'https://www.google.com/search?q=seo%20hotel%20website&gl=us&hl=en&pws=0';
const LINK = 'a[href*="/travel/search?"]';
const ROW = '[aria-label="Hotel suggestions"]';

const load = (html) => parseHTML(html).document;
const read = (doc, url) => collectSerp(doc, url, { includeRawHtml: false });
const removeAll = (doc, sel) => doc.querySelectorAll(sel).forEach((e) => e.remove());

test('12-23: the hotel box is its own feature, not a map pack, and its hotels are not results', () => {
  const doc = load(BOX);
  const names = [...doc.querySelectorAll(`${ROW} a[data-index]`)].map((a) => a.textContent);
  assert.equal(names.length, 3);
  assert.match(names[0], /^Wanderstay Boutique Hotel.*4\.8\(477\)/);
  const d = read(doc, URL_BOX);
  assert.ok(d.serpFeatures.includes('hotel_pack'));
  assert.ok(!d.serpFeatures.includes('local_pack'));
  assert.deepEqual(d.organicResults.map((r) => r.domain), ['bunkhousehotels.com', 'tripadvisor.com']);
});

test('12-23: the links and the row label each mark the hotel box without the other', () => {
  const noRow = load(BOX);
  noRow.querySelectorAll(ROW).forEach((e) => e.removeAttribute('aria-label'));
  assert.ok(read(noRow, URL_BOX).serpFeatures.includes('hotel_pack'), 'the links alone');
  const noLinks = load(BOX);
  noLinks.querySelectorAll(LINK).forEach((a) => a.setAttribute('href', '/elsewhere'));
  assert.ok(read(noLinks, URL_BOX).serpFeatures.includes('hotel_pack'), 'the label alone');
  const neither = load(BOX);
  removeAll(neither, '#Odp5De');
  assert.ok(!read(neither, URL_BOX).serpFeatures.includes('hotel_pack'), 'no box, no feature');
});

test('12-23: a hotel link inside an AI Overview is the overview\'s, not a hotel box', () => {
  const doc = load(BOX);
  const box = doc.querySelector('#Odp5De');
  const aio = doc.createElement('div');
  aio.setAttribute('data-subtree', 'aio');
  box.replaceWith(aio);
  aio.append(box);
  assert.ok(!read(doc, URL_BOX).serpFeatures.includes('hotel_pack'));
});

test('12-23: the cards of a hotel carousel are not organic results', () => {
  const doc = load(CAROUSEL);
  assert.equal(doc.querySelectorAll('a[href^="https://search.google.com/local/"]').length, 4, 'the cards are in the fixture');
  const d = read(doc, URL_CAROUSEL);
  assert.deepEqual(d.organicResults.map((r) => r.domain), ['seohotel.co.ke', 'hotelseo.agency']);
  assert.equal(doc.querySelectorAll(`#rhs ${LINK}`).length, 1, 'the panel link is in the fixture');
  assert.ok(!d.serpFeatures.includes('hotel_pack'), 'neither a carousel nor one hotel\'s panel is the hotel box');
});

test('12-23: search.google.com is still a publisher everywhere but /local/', () => {
  const doc = load(CAROUSEL);
  const a = doc.querySelector('div.tF2Cxc a[href]');
  a.setAttribute('href', 'https://search.google.com/test/rich-results');
  const d = read(doc, URL_CAROUSEL);
  assert.equal(d.organicResults[0].domain, 'search.google.com');
});
