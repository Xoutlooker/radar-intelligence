// ---------------------------------------------------------------------------
// Podcast-epizódok a csatornákból: közös segédfüggvények.
//
// Böngészőbiztos (nincs node:crypto): az RSS-csatlakozó is használja, és a
// csatlakozók a kliens csomagba is bekerülnek.
// ---------------------------------------------------------------------------

/** itunes:duration → másodperc. Elfogad "3725", "62:05", "1:02:05" alakot. */
export function parseDuration(v: unknown): number | undefined {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  if (!/^\d+(:\d{1,2}){1,2}$/.test(s)) return undefined;
  return s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** FNV-1a, 2×32 bit, hexában: rövid, stabil azonosító böngészőben is. */
function fnv(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/**
 * Egy epizód azonosítója, csatornán belül: a guid (ha van), különben a
 * hangfájl címe. Ugyanaz kerül az említés externalId-jába és az átirat
 * táblájába, így az átirat ugyanazt az említést frissíti.
 */
export const episodeKey = (feedUrl: string, guidOrAudio: string): string => `pod:${fnv(`${feedUrl}\n${guidOrAudio}`)}`;

/** 754 → "12:34", 3725 → "1:02:05" */
export function formatTimestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(r).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** A podcastoldal ezt a formát érti: "Műsor · 60 min" (lib/podcasts.ts). */
export const showCommunity = (show: string, durationSec?: number): string =>
  durationSec ? `${show} · ${Math.max(1, Math.round(durationSec / 60))} min` : show;
