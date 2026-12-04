import { tr, trf } from '../tr';
import type { Connector, ListeningQuery, RawMention } from './types';
import { excerptAround, truncate } from './util';
import { cfg } from '@/lib/connector-config';
import { fold, hasTermFolded } from '@/lib/text-match';

// YouTube Data API v3.
//
// A Google 2026 végén két külön keretet ad egy projektnek:
//   - search.list: napi 100 HÍVÁS (külön keret, hívásonként 1 egység);
//   - minden más (videos.list, playlistItems.list, channels.list): napi 10 000 egység.
// A keretek csendes-óceáni idő szerint éjfélkor nullázódnak (magyar idő szerint
// reggel 9 körül). A régi csatlakozó egy körben 2 keresést indított, ami 15 perces
// gyűjtés mellett 1–2 óra alatt elfogyasztotta a napi keretet, utána egész nap
// HTTP 403-at kapott.
//
// Ezért két út van:
//   1. Kulcsszavas keresés – ritkán, a napi keretet a nap folyamán elosztva
//      (az adagolás szerveroldalon, a lib/youtube-quota.ts-ben van). Egy hívás egy
//      keresés: a kifejezéseket a YouTube saját VAGY-operátorával (|) fűzzük össze.
//   2. Csatornafigyelés – a megadott csatornák (YOUTUBE_CHANNELS) új videói
//      körönként, a feltöltési lejátszási listájukból. Csatornánként 1 egység a nagy
//      keretből, a 100 keresést nem érinti. A projekt kulcsszavaira itt helyben szűrünk.
//
// Amit az API nem ad: más csatornák feliratai (captions.download csak a videó
// tulajdonosának engedélyével megy), ezért a videóban elhangzó szöveget nem
// látjuk – csak a címet, a leírást és a címkéket.
//
// Ez a fájl a böngészőbe is bekerül (SOURCE_META), ezért adatbázist nem érhet el:
// a keresés engedélyét az ingest adja meg a lekérdezés `youtubeSearch` mezőjében.

const API = 'https://www.googleapis.com/youtube/v3';

/** Ennyi kifejezés megy egy keresésbe (VAGY-kapcsolattal). */
export const TERMS_PER_SEARCH = 5;
/** Csatornánként ennyi legutóbbi feltöltést nézünk meg körönként. */
const UPLOADS_PER_CHANNEL = 10;
/** Legfeljebb ennyi figyelt csatorna. */
export const MAX_CHANNELS = Math.max(1, Number(process.env.YOUTUBE_MAX_CHANNELS) || 60);
/** Milyen régi videók érdekelnek (óra). */
const LOOKBACK_HOURS = Math.max(1, Number(process.env.YOUTUBE_LOOKBACK_HOURS) || 72);

type Snippet = {
  title: string; description: string; channelTitle: string; channelId?: string;
  publishedAt: string; defaultAudioLanguage?: string; defaultLanguage?: string; tags?: string[];
};
type Video = { id: string; snippet?: Snippet; statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } };
type ApiError = { error?: { code?: number; message?: string; errors?: { reason?: string }[] } };

/** A YouTube API hibája, a Google által megadott okkal (quotaExceeded, keyInvalid…). */
export class YoutubeApiError extends Error {
  constructor(message: string, readonly status: number, readonly reason: string) { super(message); }
}

/** Érthető hibaüzenet a Google hibaválaszából. */
export function youtubeErrorMessage(status: number, body: ApiError | null): { reason: string; message: string } {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const raw = body?.error?.message ?? '';
  if (/quota|dailyLimit/i.test(reason)) {
    return { reason: 'quotaExceeded', message: tr("YouTube: the daily quota is used up; it resets around 09:00 Hungarian time") };
  }
  if (reason === 'accessNotConfigured' || /has not been used|is disabled/i.test(raw)) {
    return { reason, message: tr("YouTube: the YouTube Data API v3 is not enabled in the Google Cloud project of the key") };
  }
  if (reason === 'keyInvalid' || /API key not valid/i.test(raw)) {
    return { reason: 'keyInvalid', message: tr("YouTube: the API key is not valid") };
  }
  if (/referer|referrer|ip address|blocked/i.test(raw) || reason === 'forbidden') {
    return { reason: reason || 'forbidden', message: trf("YouTube: the key is not allowed to make this request ({0})", truncate(raw || reason, 120)) };
  }
  return { reason: reason || `http${status}`, message: trf("YouTube error: HTTP {0} {1}", status, truncate(raw, 120)) };
}

async function api<T>(path: string, params: Record<string, string>, key: string): Promise<T> {
  const url = `${API}/${path}?${new URLSearchParams({ ...params, key })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store', headers: { Accept: 'application/json' } });
  const text = await res.text();
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { /* lent kezeljük */ }
  if (!res.ok) {
    const { reason, message } = youtubeErrorMessage(res.status, body as ApiError | null);
    throw new YoutubeApiError(message, res.status, reason);
  }
  if (body === null) throw new Error(tr("YouTube: the answer is not JSON"));
  return body as T;
}

// ---------------------------------------------------------------------------
// Keresés

/**
 * A YouTube-keresésből kimaradnak a legfeljebb 3 betűs, szóköz nélküli
 * kifejezések (pl. „NKE”): ezek más nyelveken közönséges szavak vagy tőzsdei
 * jelek (igbo „nke”, Nike: $NKE), a keresés tele lett zajjal. A figyelt
 * (magyar) csatornák videóinál továbbra is számítanak.
 */
export function youtubeSearchTerms(terms: string[]): string[] {
  return terms.filter((t) => {
    const s = t.replace(/["|]/g, ' ').trim();
    return s.length > 3 || /\s/.test(s);
  });
}

const quote = (t: string) => {
  const s = t.replace(/["|]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.includes(' ') ? `"${s}"` : s;
};

/**
 * A keresőkifejezés: `"a b"|c|d -e`. A YouTube a `|`-t VAGY-ként, a `-` előtagot
 * kizárásként érti. Egy hívás így több kifejezést lefed, ugyanannyi keretért.
 */
export function youtubeSearchQuery(q: Pick<ListeningQuery, 'anyTerms' | 'excludeTerms'>, max = TERMS_PER_SEARCH): string {
  const any = youtubeSearchTerms(q.anyTerms).map(quote).filter(Boolean).slice(0, max);
  const not = (q.excludeTerms ?? []).map(quote).filter(Boolean).slice(0, 5).map((t) => `-${t}`);
  return [any.join('|'), ...not].filter(Boolean).join(' ');
}

/** A keresés paraméterei: ország (regionCode) és nyelv (relevanceLanguage) a projektből. */
export function youtubeSearchParams(q: ListeningQuery, now = new Date()): Record<string, string> {
  const p: Record<string, string> = {
    part: 'snippet', type: 'video', order: 'date', maxResults: '50',
    q: youtubeSearchQuery(q),
    publishedAfter: new Date(now.getTime() - LOOKBACK_HOURS * 3600_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
  const country = q.countries.find((c) => /^[A-Za-z]{2}$/.test(c));
  if (country) p.regionCode = country.toUpperCase();
  const lang = q.languages.find((l) => /^[A-Za-z]{2}$/.test(l));
  if (lang) p.relevanceLanguage = lang.toLowerCase();
  return p;
}

/** Videók részletei (teljes leírás, címkék, nyelv, nézettség), 50-esével, hívásonként 1 egység. */
async function videoDetails(ids: string[], key: string): Promise<Video[]> {
  const out: Video[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const r = await api<{ items?: Video[] }>('videos', { part: 'snippet,statistics', id: ids.slice(i, i + 50).join(','), maxResults: '50' }, key);
    out.push(...(r.items ?? []));
  }
  return out;
}

async function searchVideos(q: ListeningQuery, key: string): Promise<Video[]> {
  if (!youtubeSearchQuery(q)) return [];
  const r = await api<{ items?: { id?: { videoId?: string } }[] }>('search', youtubeSearchParams(q), key);
  const ids = [...new Set((r.items ?? []).map((i) => i.id?.videoId).filter((x): x is string => Boolean(x)))];
  return ids.length ? videoDetails(ids, key) : [];
}

// ---------------------------------------------------------------------------
// Csatornafigyelés

export type ChannelRef = { id?: string; handle?: string };

/**
 * A figyelt csatornák listája: @név, csatorna-URL (youtube.com/@név,
 * youtube.com/channel/UC…) vagy UC… azonosító, vesszővel, szóközzel vagy új
 * sorral elválasztva. A # utáni rész megjegyzés.
 */
export function parseChannelList(raw: string | undefined): ChannelRef[] {
  const seen = new Set<string>();
  const out: ChannelRef[] = [];
  for (const line of (raw ?? '').split(/\r?\n/)) {
    for (const tok of line.replace(/#.*$/, '').split(/[\s,;]+/)) {
      const t = tok.trim();
      if (!t) continue;
      const id = t.match(/(?:^|\/channel\/)(UC[\w-]{22})(?:[/?]|$)/)?.[1];
      const handle = id ? undefined : t.match(/(?:^|youtube\.com\/)@([\p{L}\p{N}._-]{3,100})/iu)?.[1];
      if (!id && !handle) continue;
      const k = id ?? `@${handle!.toLowerCase()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(id ? { id } : { handle });
    }
  }
  return out.slice(0, MAX_CHANNELS);
}

/** Van-e figyelt csatorna (az ingest ennek alapján indít keresés nélküli kört). */
export function youtubeChannelsConfigured(): boolean {
  return parseChannelList(cfg('YOUTUBE_CHANNELS')).length > 0;
}

/** A feltöltések lejátszási listája: UC… → UU…; a @név feloldása 1 egység, egyszer. */
const uploadsByHandle = new Map<string, { at: number; uploads: string | null }>();
async function uploadsPlaylist(ref: ChannelRef, key: string): Promise<string | null> {
  if (ref.id) return `UU${ref.id.slice(2)}`;
  const h = ref.handle!.toLowerCase();
  const hit = uploadsByHandle.get(h);
  // A nem található nevet 6 óra múlva újra megpróbáljuk.
  if (hit && (hit.uploads || Date.now() - hit.at < 6 * 3600_000)) return hit.uploads;
  const r = await api<{ items?: { id: string }[] }>('channels', { part: 'id', forHandle: `@${ref.handle}` }, key);
  const id = r.items?.[0]?.id;
  const uploads = id ? `UU${id.slice(2)}` : null;
  if (!uploads) console.warn(trf("[youtube] channel not found: @{0}", ref.handle!));
  uploadsByHandle.set(h, { at: Date.now(), uploads });
  return uploads;
}

async function channelVideos(key: string, refs: ChannelRef[]): Promise<Video[]> {
  const since = Date.now() - LOOKBACK_HOURS * 3600_000;
  const ids: string[] = [];
  let firstError: unknown = null;
  let ok = 0;
  // Négyesével, hogy sok csatornánál se induljon egyszerre minden kérés.
  for (let i = 0; i < refs.length; i += 4) {
    await Promise.all(refs.slice(i, i + 4).map(async (ref) => {
      try {
        const playlistId = await uploadsPlaylist(ref, key);
        if (!playlistId) return;
        const r = await api<{ items?: { contentDetails?: { videoId?: string; videoPublishedAt?: string } }[] }>(
          'playlistItems', { part: 'contentDetails', playlistId, maxResults: String(UPLOADS_PER_CHANNEL) }, key,
        );
        ok++;
        for (const it of r.items ?? []) {
          const vid = it.contentDetails?.videoId;
          const at = it.contentDetails?.videoPublishedAt ? Date.parse(it.contentDetails.videoPublishedAt) : NaN;
          if (vid && (Number.isNaN(at) || at >= since)) ids.push(vid);
        }
      } catch (e) {
        // Egy hibás csatorna nem állítja meg a többit; a kerethibát viszont továbbadjuk.
        if (e instanceof YoutubeApiError && e.reason !== 'playlistNotFound' && e.status !== 404) firstError ??= e;
      }
    }));
    if (firstError instanceof YoutubeApiError && ['quotaExceeded', 'keyInvalid', 'accessNotConfigured'].includes(firstError.reason)) break;
  }
  if (ok === 0 && firstError) throw firstError;
  return ids.length ? videoDetails([...new Set(ids)], key) : [];
}

/**
 * Egy körön belül minden projekt és lekérdezés ugyanazokat a csatornákat nézné:
 * az eredményt 10 percig megtartjuk (a gyűjtés 15 percenként fut), így a
 * csatornák körönként egyszer kerülnek lekérésre.
 */
const CHANNEL_TTL_MS = 10 * 60_000;
let channelCache: { sig: string; at: number; videos: Promise<Video[]> } | null = null;
function channelVideosCached(key: string, raw: string): Promise<Video[]> {
  const refs = parseChannelList(raw);
  const sig = JSON.stringify(refs);
  if (channelCache && channelCache.sig === sig && Date.now() - channelCache.at < CHANNEL_TTL_MS) return channelCache.videos;
  const videos = channelVideos(key, refs);
  channelCache = { sig, at: Date.now(), videos };
  videos.catch(() => { if (channelCache?.videos === videos) channelCache = null; });
  return videos;
}

// ---------------------------------------------------------------------------
// Átalakítás

/**
 * A szöveg: a leírásnak az a része, ahol a keresett kifejezés előfordul, utána a
 * címkék. A keresés leírás-részlete csak kb. 160 karakter, ezért a teljes
 * leírást a videos.list-ből vesszük; a címkék is ide kerülnek, hogy a központi
 * kulcsszószűrő is lássa őket.
 */
export function videoContent(s: Pick<Snippet, 'title' | 'description' | 'tags'>, terms: string[]): string {
  const desc = (s.description ?? '').trim() || s.title;
  const folded = fold(desc);
  const hit = terms.find((t) => t.trim() && hasTermFolded(folded, t));
  const body = hit ? excerptAround(desc, hit, 900) : truncate(desc, 900);
  const tags = (s.tags ?? []).filter(Boolean).slice(0, 20).join(', ');
  return tags ? `${body}\n[${truncate(tags, 300)}]` : body;
}

export function videoToMention(v: Video, terms: string[]): RawMention | null {
  const s = v.snippet;
  if (!s) return null;
  const st = v.statistics ?? {};
  return {
    source: 'youtube',
    externalId: v.id,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    title: s.title,
    content: videoContent(s, terms),
    author: s.channelTitle,
    // A felület a „handle”-t a név elé teszi: a csatornaazonosító (UC…) ott
    // olvashatatlan lenne, ezért nem adjuk át.
    community: s.channelTitle,
    publishedAt: new Date(s.publishedAt),
    language: (s.defaultAudioLanguage || s.defaultLanguage)?.slice(0, 2).toLowerCase(),
    engagement: {
      likes: Number(st.likeCount ?? 0),
      comments: Number(st.commentCount ?? 0),
      views: Number(st.viewCount ?? 0),
    },
    reach: Number(st.viewCount ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Nyelvi szűrés
//
// A regionCode/relevanceLanguage a YouTube-nál csak rangsorol, nem szűr: egy
// magyar projekt keresése is hozott igbo, kinyarwanda, hindi videókat. A videó
// akkor marad, ha a megadott nyelve a projekt nyelve, vagy – magyar projektnél –
// a szövege magyarnak látszik.

const HU_WORDS = new Set([
  'az', 'és', 'hogy', 'nem', 'egy', 'is', 'van', 'volt', 'lesz', 'meg', 'már', 'csak', 'mint', 'ez', 'azt', 'ezt',
  'kell', 'után', 'között', 'alatt', 'mert', 'vagy', 'pedig', 'még', 'szerint', 'című', 'részt', 'hírek', 'magyar',
  'magyarország', 'budapest', 'egyetem', 'egyetemi', 'kormány', 'interjú', 'beszélgetés', 'adás', 'műsor', 'ma',
  'mit', 'miért', 'hogyan', 'mikor', 'aki', 'ami', 'amely', 'nagyon', 'így', 'úgy', 'sem', 'ellen', 'számára',
]);

/** Magyarnak látszik-e a szöveg: jellegzetes szavak és ékezetek alapján. */
export function looksHungarian(text: string): boolean {
  const lower = text.toLowerCase();
  const words = lower.match(/[\p{L}]+/gu) ?? [];
  let score = 0;
  for (const w of words) if (HU_WORDS.has(w)) score++;
  if (/[őű]/.test(lower)) score += 2;
  else if (/[áéíóöüú]/.test(lower)) score += 1;
  return score >= 2;
}

/** Megtartható-e a videó a projekt nyelvei alapján. */
export function languageAllowed(m: Pick<RawMention, 'title' | 'content' | 'language'>, languages: string[]): boolean {
  const langs = languages.map((l) => l.slice(0, 2).toLowerCase()).filter(Boolean);
  if (langs.length === 0) return true;
  const declared = m.language?.slice(0, 2).toLowerCase();
  if (declared && langs.includes(declared)) return true;
  if (langs.includes('hu') && looksHungarian(`${m.title ?? ''} ${m.content}`)) return true;
  // Nyelvfelismerés csak magyarra van: más nyelvű projektnél a nyelv nélküli videó marad.
  if (!declared && langs.some((l) => l !== 'hu')) return true;
  return false;
}

/** A csatornák videóit helyben szűrjük: kell legalább egy kifejezés (szó elején, ékezet nélkül). */
export function matchesAny(m: Pick<RawMention, 'title' | 'content'>, terms: string[]): boolean {
  const list = terms.filter((t) => t.trim());
  if (list.length === 0) return false;
  const text = fold(`${m.title ?? ''} ${m.content}`);
  return list.some((t) => hasTermFolded(text, t));
}

// ---------------------------------------------------------------------------
// A keresés kerethibáját az ingest innen olvassa ki, és aznapra lezárja a keresést.
let quotaHit = false;
export function takeYoutubeQuotaHit(): boolean {
  const v = quotaHit;
  quotaHit = false;
  return v;
}

export const youtube: Connector = {
  id: 'youtube',
  label: tr("YouTube"),
  tier: 'freekey',
  enabled: () => Boolean(cfg('YOUTUBE_API_KEY')),
  disabledReason: tr("Requires a YouTube API key (free from Google Cloud Console): enter it here"),
  async fetchMentions(q) {
    const key = cfg('YOUTUBE_API_KEY')!;
    const channels = cfg('YOUTUBE_CHANNELS') ?? '';
    const terms = q.anyTerms;
    const [searched, watched] = await Promise.allSettled([
      q.youtubeSearch ? searchVideos(q, key) : Promise.resolve([] as Video[]),
      parseChannelList(channels).length ? channelVideosCached(key, channels) : Promise.resolve([] as Video[]),
    ]);
    const out: RawMention[] = [];
    if (searched.status === 'fulfilled') {
      for (const v of searched.value) {
        const m = videoToMention(v, terms);
        if (m && languageAllowed(m, q.languages)) out.push(m);
      }
    }
    if (watched.status === 'fulfilled') {
      for (const v of watched.value) {
        const m = videoToMention(v, terms);
        // A figyelt csatornákat a felhasználó választotta: itt nincs nyelvi szűrés.
        if (m && matchesAny(m, terms)) out.push(m);
      }
    }
    // A keresés saját keretének kimerülése: aznapra nem keresünk többet.
    if (searched.status === 'rejected' && searched.reason instanceof YoutubeApiError && searched.reason.reason === 'quotaExceeded') quotaHit = true;
    // Hibát csak akkor jelzünk, ha minden elindított rész elbukott: a
    // csatornafigyelés akkor is menjen, ha a keresés kerete elfogyott.
    const attempted = [q.youtubeSearch ? searched : null, parseChannelList(channels).length ? watched : null]
      .filter((r): r is PromiseSettledResult<Video[]> => r !== null);
    const failed = attempted.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed.length > 0 && failed.length === attempted.length) throw failed[0].reason;
    if (searched.status === 'rejected') console.error(trf("[youtube] search: {0}", String((searched.reason as Error)?.message ?? searched.reason)));
    if (watched.status === 'rejected') console.error(trf("[youtube] channels: {0}", String((watched.reason as Error)?.message ?? watched.reason)));
    return out;
  },
};
