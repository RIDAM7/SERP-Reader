/**
 * Export. Pure builders — no DOM, no downloads, no storage, so these are testable.
 *
 * Organic results and PAA go to separate CSVs rather than one file with mixed
 * row shapes. A single CSV holding both means every consumer has to filter by a
 * type column before it can do arithmetic, and the first person to open it in a
 * spreadsheet averages across both without noticing.
 *
 * Two ways in, one set of bytes out. The string functions (`organicCsv`, …,
 * `serpsJson`) take an array and return the whole file. `buildExport` takes the
 * records one at a time and returns Blobs, which is what the extension uses: a
 * 50-search batch with snapshots is past 64 MiB, more than one extension
 * message can carry and more than is comfortable as one string. Both share the
 * headers and row builders below, so the files cannot drift apart.
 */
import type { SerpData } from '../types/serp';

/** RFC 4180: quote anything containing a comma, quote or newline; double inner quotes. */
function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const csvLine = (row: unknown[]): string => row.map(cell).join(',') + '\r\n';

const toCsv = (header: string[], rows: unknown[][]): string =>
  [header.join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n';

const ORGANIC_HEADER = [
  'keyword', 'timestamp', 'google_domain', 'country', 'language', 'device',
  'position', 'title', 'url', 'domain', 'displayed_url', 'snippet', 'serp_id',
];

function organicRows(s: SerpData): unknown[][] {
  return s.organicResults.map((r) => [
    s.metadata.query, s.collectedAt, s.metadata.googleDomain, s.metadata.country ?? '',
    s.metadata.language ?? '', s.metadata.device, r.position, r.title, r.url, r.domain,
    r.displayedUrl ?? '', r.snippet ?? '', s.id,
  ]);
}

export function organicCsv(serps: SerpData[]): string {
  return toCsv(ORGANIC_HEADER, serps.flatMap(organicRows));
}

const PAA_HEADER = [
  'keyword', 'timestamp', 'country', 'order', 'question', 'answer',
  'source_url', 'source_domain', 'expanded', 'serp_id',
];

function paaRows(s: SerpData): unknown[][] {
  return s.paa.map((p) => [
    s.metadata.query, s.collectedAt, s.metadata.country ?? '', p.order, p.question,
    p.answer ?? '', p.sourceUrl ?? '', p.sourceDomain ?? '', p.expanded, s.id,
  ]);
}

export function paaCsv(serps: SerpData[]): string {
  return toCsv(PAA_HEADER, serps.flatMap(paaRows));
}

/**
 * AI Overview citations, one row per cited source.
 *
 * The most valuable export for GEO work and the reason a third file exists:
 * "which domains does Google quote for this query" is a different question from
 * "what ranks", and squeezing it into the organic CSV would hide it.
 *
 * `site_name` is last so readers keyed on the older columns' positions keep
 * working. It is the name a source card shows, and what a row with an empty
 * domain was.
 */
const AI_CITATIONS_HEADER = ['keyword', 'timestamp', 'country', 'citation_order', 'title', 'url', 'domain', 'serp_id', 'site_name'];

function aiCitationRows(s: SerpData): unknown[][] {
  if (!s.aiOverview?.present) return [];
  return s.aiOverview.sources.map((c) => [
    s.metadata.query, s.collectedAt, s.metadata.country ?? '', c.order,
    c.title ?? '', c.url, c.domain, s.id, c.siteName ?? '',
  ]);
}

export function aiCitationsCsv(serps: SerpData[]): string {
  return toCsv(AI_CITATIONS_HEADER, serps.flatMap(aiCitationRows));
}

const FEATURES_HEADER = ['keyword', 'timestamp', 'country', 'organic_results', 'ads', 'paa', 'ai_overview', 'features'];

function featureRow(s: SerpData): unknown[] {
  return [
    s.metadata.query, s.collectedAt, s.metadata.country ?? '', s.organicResults.length,
    s.ads.length, s.paa.length, s.aiOverview?.present ? 'yes' : 'no', s.serpFeatures.join(' '),
  ];
}

export function featuresCsv(serps: SerpData[]): string {
  return toCsv(FEATURES_HEADER, serps.map(featureRow));
}

const jsonRecord = (s: SerpData, includeRawHtml: boolean): SerpData | Omit<SerpData, 'rawHtml'> =>
  includeRawHtml ? s : { ...s, rawHtml: undefined };

/**
 * The full record set as JSON.
 *
 * `includeRawHtml` is REQUIRED, deliberately. It used to default to false, and
 * both call sites took the default without saying so — which meant "Export all"
 * silently discarded every snapshot while the popup checkbox that captured them
 * said, truthfully, that they had been kept. A 15-capture export looked complete
 * and could not be re-parsed after a parser fix.
 *
 * Snapshots are the only thing in this dataset that cannot be regenerated: a
 * count can be recomputed, a SERP from last Tuesday cannot be re-collected. So
 * dropping them is a choice a caller has to make out loud.
 */
export function serpsJson(serps: SerpData[], includeRawHtml: boolean): string {
  const payload = serps.map((s) => jsonRecord(s, includeRawHtml));
  return JSON.stringify({ exportedAt: new Date().toISOString(), count: payload.length, serps: payload }, null, 2);
}

export interface ExportFile {
  filename: string;
  /** The MIME type the Blob carries, and the one the download is given. */
  type: string;
  blob: Blob;
}

export interface ExportOptions {
  /** Same rule as serpsJson: say out loud whether snapshots go in. */
  includeRawHtml: boolean;
  /** The date in every filename, e.g. 2026-11-10. */
  stamp: string;
  /** Defaults to the time the last record was read. */
  exportedAt?: string;
  /** Called after each record, with how many have been read so far. */
  onRecord?: (done: number) => void;
}

/**
 * The five export files, built from records read one at a time.
 *
 * Byte for byte what the string functions above produce for the same records
 * in the same order. The JSON is written as an envelope around one
 * `JSON.stringify(record, null, 2)` per record, indented four more spaces —
 * exactly how the whole-array stringify lays it out, because a string value's
 * newlines come out escaped, so every literal newline is indentation.
 *
 * Each record's text becomes its own Blob straight away, so the batch never
 * sits in memory as one string, and only the record being read is held as an
 * object. The source can be an array or an async generator over storage.
 */
export async function buildExport(
  serps: Iterable<SerpData> | AsyncIterable<SerpData>,
  opts: ExportOptions,
): Promise<{ count: number; files: ExportFile[] }> {
  const json: Blob[] = [];
  const organic: Blob[] = [new Blob([ORGANIC_HEADER.join(',') + '\r\n'])];
  const paa: Blob[] = [new Blob([PAA_HEADER.join(',') + '\r\n'])];
  const citations: Blob[] = [new Blob([AI_CITATIONS_HEADER.join(',') + '\r\n'])];
  const features: Blob[] = [new Blob([FEATURES_HEADER.join(',') + '\r\n'])];
  const csvBlob = (rows: unknown[][]) => new Blob([rows.map(csvLine).join('')]);

  let count = 0;
  for await (const s of serps) {
    const body = JSON.stringify(jsonRecord(s, opts.includeRawHtml), null, 2).replace(/\n/g, '\n    ');
    json.push(new Blob([(count ? ',\n    ' : '\n    ') + body]));
    organic.push(csvBlob(organicRows(s)));
    paa.push(csvBlob(paaRows(s)));
    citations.push(csvBlob(aiCitationRows(s)));
    features.push(csvBlob([featureRow(s)]));
    count++;
    opts.onRecord?.(count);
  }

  const exportedAt = opts.exportedAt ?? new Date().toISOString();
  const head = `{\n  "exportedAt": ${JSON.stringify(exportedAt)},\n  "count": ${count},\n  "serps": [`;
  const tail = count ? '\n  ]\n}' : ']\n}';

  const { stamp } = opts;
  const csv = 'text/csv';
  return {
    count,
    files: [
      { filename: `serps-${stamp}.json`, type: 'application/json', blob: new Blob([head, ...json, tail], { type: 'application/json' }) },
      { filename: `organic_results-${stamp}.csv`, type: csv, blob: new Blob(organic, { type: csv }) },
      { filename: `paa-${stamp}.csv`, type: csv, blob: new Blob(paa, { type: csv }) },
      { filename: `ai_citations-${stamp}.csv`, type: csv, blob: new Blob(citations, { type: csv }) },
      { filename: `serp_features-${stamp}.csv`, type: csv, blob: new Blob(features, { type: csv }) },
    ],
  };
}
