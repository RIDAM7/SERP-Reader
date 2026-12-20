/**
 * What the URL and page say about the search itself.
 *
 * Every field here comes from the URL or the rendered page. The location
 * parameters matter more than they look: a capture with no `gl` is a capture
 * from wherever the browser was, and six months later nobody remembers where
 * that was. Recording `gl`, `hl`, `uule` and `pws` is what makes a capture
 * comparable to the next one.
 */
import type { SerpFeature, SerpMetadata } from '../types/serp';
import { INTERSTITIAL } from './selectors';
import { hiddenInMarkup, pickAll, text } from './utils';

const GOOGLE_SEARCH = /^\/(search|webhp)$/;

export function isGoogleSerp(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)google\.[a-z.]+$/i.test(u.hostname) && GOOGLE_SEARCH.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Is Google asking the person something before it shows results: its consent
 * page, or its "unusual traffic" reCAPTCHA? Null when not.
 *
 * The reader never answers either. Opening the overview's sources and the
 * People Also Ask answers are clicks on the page, and a click must not land on
 * a consent button or a CAPTCHA, so a capture stops here and says why.
 */
export function googleInterstitial(doc: Document): 'consent' | 'captcha' | null {
  const shown = (el: Element) => !hiddenInMarkup(el);
  if (pickAll(doc, INTERSTITIAL.consent).some(shown)) return 'consent';
  if (pickAll(doc, INTERSTITIAL.dialogs).some((el) => shown(el) && INTERSTITIAL.consentText.test(text(el)))) return 'consent';
  if (pickAll(doc, INTERSTITIAL.captcha).some(shown)) return 'captcha';
  if (doc.body && INTERSTITIAL.captchaText.test(doc.body.textContent ?? '') && !doc.querySelector('#rso, #search')) return 'captcha';
  return null;
}

export function parseMetadata(
  doc: Document,
  pageUrl: string,
  counts: { organic: number; ads: number; paa: number; features: SerpFeature[] },
): SerpMetadata {
  let u: URL;
  try {
    u = new URL(pageUrl);
  } catch {
    u = new URL('https://www.google.com/search');
  }
  const p = u.searchParams;

  const query = p.get('q') ?? p.get('query') ?? '';
  const num = Number(p.get('num'));

  /*
   * Device is read from the URL and the viewport rather than the user agent:
   * this runs in whatever browser the person is using, and a narrow window on a
   * desktop genuinely returns the mobile layout, which is what the capture
   * should say.
   */
  const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const device: 'desktop' | 'mobile' = width > 0 && width < 768 ? 'mobile' : 'desktop';

  return {
    query,
    url: pageUrl,
    googleDomain: u.hostname,
    language: p.get('hl') ?? doc.documentElement.getAttribute('lang') ?? undefined,
    country: p.get('gl') ?? undefined,
    uule: p.get('uule') ?? undefined,
    requestedResults: Number.isFinite(num) && num > 0 ? num : undefined,
    personalisationDisabled: p.get('pws') === '0' ? true : undefined,
    device,
    timestamp: new Date().toISOString(),
    organicResultCount: counts.organic,
    adCount: counts.ads,
    paaCount: counts.paa,
    features: counts.features,
  };
}
