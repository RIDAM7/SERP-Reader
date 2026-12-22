/**
 * "Export all", for the history page and the popup.
 *
 * Runs in the extension page itself: reads storage directly, builds the five
 * files as Blobs and downloads them. It used to ask the service worker for
 * every record in one GET_ALL message, and a 50-search batch with snapshots
 * passed Chrome's 64 MiB per-message cap ("Message exceeded maximum allowed
 * size of 64MiB") — the export then failed with nothing downloaded.
 */
import { iterateSerps } from './db';
import { buildExport } from './export';

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  // Generous: the files are tens of megabytes, and the URL costs nothing but
  // memory until the page closes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads the five export files. Returns how many captures they hold; 0 downloads nothing. */
export async function exportAll(onRecord?: (done: number) => void): Promise<number> {
  const stamp = new Date().toISOString().slice(0, 10);
  // true: snapshots are why this export can be re-parsed after a parser fix.
  const { count, files } = await buildExport(iterateSerps(), { includeRawHtml: true, stamp, onRecord });
  if (!count) return 0;
  for (const f of files) downloadBlob(f.filename, f.blob);
  return count;
}
