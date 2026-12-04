import { trf } from '@/lib/tr';
import { getDb, getMeta, setMeta } from '@/lib/db';
import { projects } from '@/lib/db/schema';

// A YouTube-keresés napi kerete (szerveroldal).
//
// A search.list-re projektenként napi 100 hívás jut (2026 vége óta külön keret),
// csendes-óceáni idő szerinti éjféltől éjfélig. 15 perces gyűjtésnél ez körönként
// kb. egy keresés az EGÉSZ példányra. Ha nem osztanánk el, a nap első másfél
// órájában elfogyna, utána pedig egész nap 403 jönne.
//
// Szabály:
//   - a napi keret (YOUTUBE_DAILY_SEARCHES, alapból 90 – marad tartalék a kézi
//     próbákra) egyenlően oszlik el a YouTube-ot használó projektek között;
//   - egy projekt a napnak csak az eltelt részével arányos adagot használhatja
//     el (+1, hogy a nap elején is legyen keresés), így a keresések egyenletesen
//     oszlanak el a nap folyamán, és egy kiesés után sem zúdul egyszerre minden;
//   - egy körben projektenként legfeljebb 2 keresés;
//   - ha a Google mégis kerethibát ad, aznapra nincs több keresés.
//
// YOUTUBE_PROJECTS=3,5 → csak ezek a projektek használják a YouTube-ot (üres = mind).

export const YT_DAILY_SEARCHES = (() => {
  const n = Number(process.env.YOUTUBE_DAILY_SEARCHES);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 90;
})();
export const YT_MAX_SEARCHES_PER_RUN = 2;

/** YOUTUBE_PROJECTS: a YouTube-ot használó projektek azonosítói (üres = mind). */
export function youtubeProjectFilter(raw = process.env.YOUTUBE_PROJECTS): Set<number> | null {
  const ids = (raw ?? '').split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? new Set(ids) : null;
}

export function youtubeAllowedFor(projectId: number): boolean {
  const f = youtubeProjectFilter();
  return !f || f.has(projectId);
}

/** A kerethez tartozó nap (csendes-óceáni idő) és annak eltelt része (0–1). */
export function quotaDay(now = new Date()): { day: string; fraction: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const secs = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  return { day: `${parts.year}-${parts.month}-${parts.day}`, fraction: Math.min(1, Math.max(0, secs / 86400)) };
}

/** Hány keresés indulhat most ennél a projektnél (tiszta függvény, tesztelhető). */
export function searchAllowance(o: {
  daily: number; projects: number; usedTotal: number; usedProject: number; fraction: number;
  exhausted?: boolean; perRun?: number;
}): number {
  if (o.exhausted || o.daily <= 0) return 0;
  const share = o.daily / Math.max(1, o.projects);
  const paced = Math.min(Math.ceil(share), Math.floor(share * o.fraction) + 1);
  const left = Math.min(paced - o.usedProject, o.daily - o.usedTotal, o.perRun ?? YT_MAX_SEARCHES_PER_RUN);
  return Math.max(0, left);
}

type Ledger = { total: number; byProject: Record<string, number>; exhausted?: boolean };
const ledgerKey = (day: string) => `youtube_searches_${day}`;

async function readLedger(day: string): Promise<Ledger> {
  return (await getMeta<Ledger>(ledgerKey(day))) ?? { total: 0, byProject: {} };
}

/** A YouTube-ot használó projektek száma (feltöltéses és Talkwalker-projekt nem számít). */
async function youtubeProjectCount(): Promise<number> {
  const db = await getDb();
  const rows = await db.select({ id: projects.id, mode: projects.mode }).from(projects);
  const f = youtubeProjectFilter();
  return rows.filter((r) => r.mode !== 'upload' && r.mode !== 'talkwalker' && (!f || f.has(r.id))).length;
}

export async function youtubeSearchAllowance(projectId: number, now = new Date()): Promise<number> {
  const { day, fraction } = quotaDay(now);
  const l = await readLedger(day);
  return searchAllowance({
    daily: YT_DAILY_SEARCHES, projects: await youtubeProjectCount(),
    usedTotal: l.total, usedProject: l.byProject[projectId] ?? 0, fraction, exhausted: l.exhausted,
  });
}

/** Elindított keresések könyvelése (a Google a hibás hívást is felszámolja, ezért indításkor). */
export async function recordYoutubeSearches(projectId: number, n: number, now = new Date()): Promise<void> {
  if (n <= 0) return;
  const { day } = quotaDay(now);
  const l = await readLedger(day);
  l.total += n;
  l.byProject[projectId] = (l.byProject[projectId] ?? 0) + n;
  await setMeta(ledgerKey(day), l);
  console.log(trf("[youtube] searches today: {0}/{1}", l.total, YT_DAILY_SEARCHES));
}

/** A Google kerethibát adott: aznapra nincs több keresés. */
export async function markYoutubeQuotaExhausted(now = new Date()): Promise<void> {
  const { day } = quotaDay(now);
  const l = await readLedger(day);
  if (l.exhausted) return;
  await setMeta(ledgerKey(day), { ...l, exhausted: true });
  console.warn(trf("[youtube] the search quota of the day is used up ({0} searches counted)", l.total));
}
