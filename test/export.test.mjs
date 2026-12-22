/**
 * Export tests.
 *
 *   npm test
 *
 * "Export all" used to fetch every record from the service worker in one
 * GET_ALL message. A 50-search batch with snapshots passed Chrome's 64 MiB
 * per-message cap and the export failed with nothing downloaded. It now reads
 * one record at a time and builds Blobs (buildExport).
 *
 * The files must stay byte for byte what they were: research scripts in another
 * repo read the CSV columns and the snapshot in the JSON. So every test here
 * compares buildExport against the whole-array string builders, which are the
 * format as it has always been written.
 *
 * Records come from the real captures in fixtures/, so the snapshots carry
 * Google's own quotes, newlines and non-ASCII text through the JSON escaping.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';

import { collectSerp } from './.parser.mjs';
import { aiCitationsCsv, buildExport, featuresCsv, organicCsv, paaCsv, serpsJson } from './.export.mjs';

const FIXTURES = 'test/fixtures';
const MESSAGE_CAP = 64 * 1024 * 1024; // Chrome: "Message exceeded maximum allowed size of 64MiB"
const EXPORTED_AT = '2026-11-10T12:00:00.000Z';

const real = readdirSync(FIXTURES)
  .filter((f) => /^(real|paa|aio)-.*\.html$/.test(f))
  .map((f, i) => {
    const d = collectSerp(
      parseHTML(readFileSync(join(FIXTURES, f), 'utf8')).document,
      'https://www.google.com/search?q=personal+injury+lawyer+denver+co&gl=us&hl=en',
      { includeRawHtml: true },
    );
    d.id = `fixture-${i}`;
    return d;
  });

const bytes = async (blob) => Buffer.from(await blob.arrayBuffer());
const sameBytes = async (blob, str, label) =>
  assert.ok((await bytes(blob)).equals(Buffer.from(str, 'utf8')), `${label} differs from the string builder`);

/** The string builders' JSON, with its clock replaced so the two can be compared. */
const oldJson = (serps, raw) =>
  serpsJson(serps, raw).replace(/^( {2}"exportedAt": )"[^"]*"/m, `$1${JSON.stringify(EXPORTED_AT)}`);

async function* lazily(n, make) {
  for (let i = 0; i < n; i++) yield make(i);
}

async function assertSameAsStringBuilders(files, serps, raw) {
  assert.deepEqual(
    files.map((f) => f.filename),
    ['serps-2026-11-10.json', 'organic_results-2026-11-10.csv', 'paa-2026-11-10.csv', 'ai_citations-2026-11-10.csv', 'serp_features-2026-11-10.csv'],
  );
  assert.deepEqual(files.map((f) => f.blob.type), ['application/json', 'text/csv', 'text/csv', 'text/csv', 'text/csv']);
  await sameBytes(files[0].blob, oldJson(serps, raw), 'serps json');
  await sameBytes(files[1].blob, organicCsv(serps), 'organic_results csv');
  await sameBytes(files[2].blob, paaCsv(serps), 'paa csv');
  await sameBytes(files[3].blob, aiCitationsCsv(serps), 'ai_citations csv');
  await sameBytes(files[4].blob, featuresCsv(serps), 'serp_features csv');
}

test('fixtures produced real records with snapshots to export', () => {
  assert.ok(real.length >= 4, `only ${real.length} fixture captures`);
  for (const d of real) assert.ok(d.rawHtml && d.rawHtml.length > 1_000, `${d.id} has no snapshot`);
  assert.ok(real.some((d) => d.rawHtml.length > 500_000), 'no full-size real snapshot among the fixtures');
  assert.ok(real.some((d) => d.organicResults.length && d.paa.length), 'no fixture has both organic results and PAA');
});

for (const raw of [true, false]) {
  test(`buildExport writes the same bytes as the string builders (rawHtml ${raw ? 'kept' : 'dropped'})`, async () => {
    const { count, files } = await buildExport(real, { includeRawHtml: raw, stamp: '2026-11-10', exportedAt: EXPORTED_AT });
    assert.equal(count, real.length);
    await assertSameAsStringBuilders(files, real, raw);
  });
}

test('buildExport with nothing stored still writes valid, empty files', async () => {
  const { count, files } = await buildExport([], { includeRawHtml: true, stamp: '2026-11-10', exportedAt: EXPORTED_AT });
  assert.equal(count, 0);
  await assertSameAsStringBuilders(files, [], true);
});

test('the CSV headers are the ones downstream scripts read', async () => {
  const { files } = await buildExport(real.slice(0, 1), { includeRawHtml: true, stamp: 'x', exportedAt: EXPORTED_AT });
  const firstLine = async (blob) => (await blob.text()).split('\r\n')[0];
  assert.equal(await firstLine(files[1].blob), 'keyword,timestamp,google_domain,country,language,device,position,title,url,domain,displayed_url,snippet,serp_id');
  assert.equal(await firstLine(files[2].blob), 'keyword,timestamp,country,order,question,answer,source_url,source_domain,expanded,serp_id');
  assert.equal(await firstLine(files[3].blob), 'keyword,timestamp,country,citation_order,title,url,domain,serp_id,site_name');
  assert.equal(await firstLine(files[4].blob), 'keyword,timestamp,country,organic_results,ads,paa,ai_overview,features');
});

test('a batch well past 64 MiB exports in full, read one record at a time', async () => {
  // 60 searches with ~1.6 MB snapshots each: ~100 MB of JSON, the size of a
  // batch that no longer fits in one extension message.
  const N = 60;
  const SNAPSHOT = 1_600_000;
  const cities = ['denver co', 'austin tx', 'phoenix az', 'miami fl', 'seattle wa'];
  const make = (i) => {
    const base = real[i % real.length];
    const d = structuredClone(base);
    d.id = `synthetic-${String(i).padStart(3, '0')}`;
    d.metadata.query = `${i % 2 ? 'immigration' : 'personal injury'} lawyer ${cities[i % cities.length]}`;
    d.collectedAt = new Date(Date.UTC(2026, 10, 10, 9, 0, i)).toISOString();
    d.rawHtml = base.rawHtml.repeat(Math.ceil(SNAPSHOT / base.rawHtml.length));
    return d;
  };

  let largest = 0;
  let oneMessage = 0;
  let seen = 0;
  const source = (async function* () {
    for await (const d of lazily(N, make)) {
      const size = JSON.stringify(d).length;
      largest = Math.max(largest, size);
      oneMessage += size;
      yield d;
    }
  })();

  const { count, files } = await buildExport(source, {
    includeRawHtml: true,
    stamp: '2026-11-10',
    exportedAt: EXPORTED_AT,
    onRecord: (done) => (seen = done),
  });
  assert.equal(count, N);
  assert.equal(seen, N);

  // The old route: every record in one GET_ALL reply. Over the cap, so Chrome
  // would refuse it; one record at a time is nowhere near.
  assert.ok(oneMessage > MESSAGE_CAP, `the synthetic batch is only ${oneMessage} bytes`);
  assert.ok(largest < MESSAGE_CAP / 16, `one record is ${largest} bytes`);

  const json = files[0].blob;
  assert.ok(json.size > MESSAGE_CAP * 1.4, `the JSON is only ${json.size} bytes`);

  const parsed = JSON.parse(await json.text());
  assert.equal(parsed.exportedAt, EXPORTED_AT);
  assert.equal(parsed.count, N);
  assert.equal(parsed.serps.length, N);
  for (const key of ['id', 'metadata', 'organicResults', 'ads', 'paa', 'aiOverview', 'serpFeatures', 'relatedSearches', 'peopleAlsoSearchFor', 'diagnostics', 'rawHtml', 'collectedAt']) {
    assert.ok(key in parsed.serps[N - 1], `record is missing ${key}`);
  }
  parsed.serps.forEach((s, i) => {
    assert.equal(s.id, make(i).id);
    assert.equal(s.rawHtml.length, make(i).rawHtml.length, `${s.id} lost part of its snapshot`);
  });

  // And still the same bytes as the whole-array builders, at this size too.
  await assertSameAsStringBuilders(files, Array.from({ length: N }, (_, i) => make(i)), true);
});
