import { tr, trf } from '../tr';
import type { Connector, ListeningQuery, RawMention } from './types';
import { truncate } from './util';
import { cfg } from '@/lib/connector-config';

// LinkedIn (web): mások NYILVÁNOS LinkedIn-posztjai és -cikkei a Tavily
// keresőindexén keresztül (hivatalos Tavily API; a LinkedIn szervereit nem
// érjük el). Részleteket ad, engagement-mutatók nélkül, de bárki posztját.
// A „LinkedIn (oldal)” csatlakozó más: az csak a saját céges oldal posztjait
// látja, a LinkedIn hivatalos API-ján.
//
// Keret (2026): a Tavily ingyenes csomagja havi 1 000 kredit, egy alap keresés
// 1 kredit. A régi kód körönként és projektenként 2 keresést indított, ami
// 15 perces gyűjtésnél 1–2 nap alatt elfogyasztotta a havi keretet. Most az
// ingest csak akkor hívja ezt a csatlakozót, ha a havi keretből jut (az
// elosztás a lib/tavily-quota.ts-ben van); egy hívás egy keresés.
//
// Ez a fájl a böngészőbe is bekerül (SOURCE_META): adatbázist nem érhet el.

type TavilyResult = { title?: string; url?: string; content?: string; published_date?: string | null };

/**
 * A keresésből kimaradnak a legfeljebb 3 betűs, szóköz nélküli kifejezések
 * (pl. „NKE”): ezek más nyelveken közönséges szavak vagy tőzsdei jelek.
 */
export function linkedinSearchTerms(terms: string[]): string[] {
  return terms.filter((t) => {
    const s = t.replace(/"/g, ' ').trim();
    return s.length > 3 || /\s/.test(s);
  });
}

const quote = (t: string) => {
  const s = t.replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
  return s.includes(' ') ? `"${s}"` : s;
};

/**
 * A keresőkifejezés: csak a lekérdezés fő kifejezései (VAGY) és a kizárások.
 * A további feltételeket (pl. „NKE-kapcsolat”) a központi szűrő alkalmazza a
 * találatokra: a Tavily természetes nyelvű kereső, egy hosszú logikai kifejezés
 * rontaná a találatokat.
 */
export function linkedinQuery(q: Pick<ListeningQuery, 'anyTerms' | 'excludeTerms'>, max = 6): string {
  const any = linkedinSearchTerms(q.anyTerms).map(quote).filter(Boolean).slice(0, max);
  if (!any.length) return '';
  const not = (q.excludeTerms ?? []).map(quote).filter(Boolean).slice(0, 5).map((t) => `-${t}`);
  return [any.length > 1 ? any.join(' OR ') : any[0], ...not].join(' ');
}

const COUNTRY: Record<string, string> = { HU: 'hungary', IT: 'italy', DE: 'germany', AT: 'austria', GB: 'united kingdom', US: 'united states' };

export function tavilyBody(q: ListeningQuery): Record<string, unknown> {
  const country = q.countries.map((c) => COUNTRY[c.toUpperCase()]).find(Boolean);
  return {
    query: linkedinQuery(q),
    include_domains: ['linkedin.com'],
    time_range: 'week',
    max_results: 20,
    search_depth: 'basic',
    // Nélküle a Tavily nem ad dátumot, és minden poszt a lekérés idejével került be.
    include_published_date: true,
    ...(country ? { country } : {}),
  };
}

/** Érthető hibaüzenet a Tavily válaszából; a kerethibát (432/433) jelöljük. */
export function tavilyError(status: number, body: string): { quota: boolean; message: string } {
  let reason = '';
  try {
    const j = JSON.parse(body) as { detail?: { error?: string } | string; error?: string };
    reason = typeof j.detail === 'string' ? j.detail : j.detail?.error ?? j.error ?? '';
  } catch { /* nem JSON */ }
  if (status === 432 || status === 433) {
    return { quota: true, message: tr("LinkedIn (web): the Tavily credits of the month are used up; the search resumes next month") };
  }
  if (status === 401) return { quota: false, message: tr("LinkedIn (web): the Tavily API key is not valid") };
  if (status === 429) return { quota: false, message: tr("LinkedIn (web): Tavily rate limit, retrying in the next cycle") };
  return { quota: false, message: trf("LinkedIn (web): Tavily error HTTP {0} {1}", status, truncate(reason, 160)) };
}

/** „Kiss Péter on LinkedIn: szöveg…” / „… | LinkedIn” → szerző és tiszta cím. */
export function parseTitle(raw: string): { author?: string; title: string } {
  const m = raw.match(/^(.{2,80}?) (?:on|su|auf|en|sur) LinkedIn[:：]\s*(.*)$/i);
  if (m) return { author: m[1].trim(), title: m[2].trim() || m[1].trim() };
  return { title: raw.replace(/\s*[|–-]\s*LinkedIn\s*$/i, '').trim() };
}

export function resultToMention(r: TavilyResult, now = new Date()): RawMention | null {
  if (!r.url) return null;
  try { if (!new URL(r.url).hostname.endsWith('linkedin.com')) return null; } catch { return null; }
  const { author, title } = parseTitle(r.title ?? '');
  const content = truncate(r.content ?? title, 800);
  if (!content) return null;
  const pub = r.published_date ? new Date(r.published_date) : null;
  return {
    source: 'linkedin_web',
    externalId: r.url,
    url: r.url,
    title: truncate(title, 300),
    content,
    author,
    community: r.url.includes('/pulse/') ? 'article' : 'post',
    publishedAt: pub && !Number.isNaN(pub.getTime()) ? pub : now,
  };
}

// A kerethibát az ingest innen olvassa ki, és arra a hónapra lezárja a keresést.
let quotaHit = false;
export function takeTavilyQuotaHit(): boolean {
  const v = quotaHit;
  quotaHit = false;
  return v;
}

export const linkedinWeb: Connector = {
  id: 'linkedin_web',
  label: tr("LinkedIn (web)"),
  tier: 'freekey',
  enabled: () => Boolean(cfg('TAVILY_API_KEY')),
  disabledReason: tr("Requires a free Tavily API key (app.tavily.com, 1,000 searches/month): enter it here"),
  async fetchMentions(q) {
    const body = tavilyBody(q);
    if (!body.query) return [];
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg('TAVILY_API_KEY')}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    });
    const text = await res.text();
    if (!res.ok) {
      const { quota, message } = tavilyError(res.status, text);
      if (quota) quotaHit = true;
      throw new Error(message);
    }
    const data = JSON.parse(text) as { results?: TavilyResult[] };
    const now = new Date();
    return (data.results ?? []).map((r) => resultToMention(r, now)).filter((m): m is RawMention => m !== null);
  },
};
