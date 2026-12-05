import { tr, trf } from '../tr';
import type { Connector, RawMention } from './types';
import { truncate } from './util';
import { cfg } from '@/lib/connector-config';
import { fold, hasTermFolded } from '@/lib/text-match';

// LinkedIn Community Management API: a SAJÁT céges oldal posztjai (a LinkedIn
// nem ad nyilvános keresést mások posztjaira; azokat a „LinkedIn (web)” keresi).
// Feltétel: jóváhagyott Community Management API-hozzáférésű LinkedIn-alkalmazás,
// és olyan felhasználó hozzáférési tokenje, aki az oldalon ADMINISTRATOR vagy
// CONTENT_ADMIN szerepű (r_organization_social jogosultsággal). A token 60 nap
// után lejár.
// Bekapcsol: LINKEDIN_ACCESS_TOKEN + LINKEDIN_ORG_ID (a Beállítások → Források oldalon).
//
// API-verzió: a LinkedIn minden hónapban új verziót ad ki, és egy verziót
// legalább egy évig támogat. A régi kód a 202409-es verziót kérte, amelyet
// 2025. szeptember 15-én kivezettek. Most LINKEDIN_API_VERSION-nel állítható,
// és évente frissíteni kell.

export const LINKEDIN_API_VERSION = (process.env.LINKEDIN_API_VERSION ?? '').match(/^\d{6}$/)?.[0] ?? '202609';

type LiPost = { id: string; commentary?: string; publishedAt?: number };

// Hívásszám: a Development tier alkalmazásonként napi 500, tagonként napi 100
// hívást enged. A saját oldal posztjai minden projektnek és lekérdezésnek
// ugyanazok, ezért a lekérést 30 percig megtartjuk (napi kb. 48 hívás), és a
// projekt kifejezéseire helyben szűrünk.
const CACHE_MS = 30 * 60_000;
let cache: { key: string; at: number; posts: Promise<RawMention[]> } | null = null;

/** Kell legalább egy kifejezés a posztban (szó eleje, ékezet nélkül). */
export function postMatches(content: string, terms: string[]): boolean {
  const list = terms.filter((t) => t.trim());
  if (!list.length) return true;
  const text = fold(content);
  return list.some((t) => hasTermFolded(text, t));
}

/** Érthető hibaüzenet a LinkedIn válaszából. */
export function linkedinError(status: number, body: string): string {
  let msg = '';
  try { msg = (JSON.parse(body) as { message?: string }).message ?? ''; } catch { /* nem JSON */ }
  if (status === 401) return tr("LinkedIn (page): the access token is invalid or expired (tokens expire after 60 days); create a new one");
  if (status === 403) return tr("LinkedIn (page): access denied; the token's user must be an administrator of the page and the app needs the Community Management API (r_organization_social)");
  if (status === 426 || /version/i.test(msg)) return trf("LinkedIn (page): API version {0} is not supported; set LINKEDIN_API_VERSION to a current version (YYYYMM)", LINKEDIN_API_VERSION);
  return trf("LinkedIn (page): HTTP {0} {1}", status, truncate(msg, 160));
}

export const linkedin: Connector = {
  id: 'linkedin',
  label: tr("LinkedIn (page)"),
  tier: 'premium',
  enabled: () => Boolean(cfg('LINKEDIN_ACCESS_TOKEN') && cfg('LINKEDIN_ORG_ID')),
  disabledReason: tr("Requires LinkedIn Access Token and Organization ID (Community Management API): enter them here"),
  async fetchMentions(q) {
    const orgId = String(cfg('LINKEDIN_ORG_ID')).replace(/^urn:li:organization:/, '').trim();
    const key = `${orgId}|${String(cfg('LINKEDIN_ACCESS_TOKEN')).slice(-8)}`;
    if (!cache || cache.key !== key || Date.now() - cache.at > CACHE_MS) {
      const posts = fetchPosts(orgId);
      cache = { key, at: Date.now(), posts };
      posts.catch(() => { if (cache?.posts === posts) cache = null; });
    }
    return (await cache.posts).filter((m) => postMatches(m.content, q?.anyTerms ?? []));
  },
};

async function fetchPosts(orgId: string): Promise<RawMention[]> {
  const author = encodeURIComponent(`urn:li:organization:${orgId}`);
  const res = await fetch(
    `https://api.linkedin.com/rest/posts?author=${author}&q=author&count=30&sortBy=LAST_MODIFIED`,
    {
      headers: {
        Authorization: `Bearer ${cfg('LINKEDIN_ACCESS_TOKEN')}`,
        'LinkedIn-Version': LINKEDIN_API_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!res.ok) throw new Error(linkedinError(res.status, await res.text()));
  const data = await res.json() as { elements?: LiPost[] };
  return (data.elements ?? []).map((p) => ({
    source: 'linkedin',
    externalId: p.id,
    url: `https://www.linkedin.com/feed/update/${p.id}`,
    content: truncate(p.commentary ?? '', 1200),
    community: tr("company page"),
    publishedAt: p.publishedAt ? new Date(p.publishedAt) : new Date(),
  } satisfies RawMention)).filter((m) => m.content);
}
