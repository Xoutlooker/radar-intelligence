import { trf } from '@/lib/tr';
import { getDb, getMeta, setMeta } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { searchAllowance } from '@/lib/youtube-quota';

// A LinkedIn (web) havi Tavily-kerete (szerveroldal).
//
// A Tavily ingyenes csomagja havi 1 000 kredit; egy alap keresés 1 kredit. A
// keretet (TAVILY_MONTHLY_SEARCHES, alapból 900, hogy maradjon tartalék) a
// LinkedInt használó projektek egyenlően kapják, a hónap eltelt részével
// arányosan adagolva (ugyanaz a szabály, mint a YouTube napi keresési
// keretén), körönként projektenként legfeljebb 1 keresés. Kerethiba (HTTP 432)
// után abban a hónapban nincs több keresés. Két projektnél ez projektenként
// kb. napi 15 keresés, vagyis nagyjából másfél óránként egy.
//
// LINKEDIN_PROJECTS=3,5 → csak ezek a projektek használják (üres = mind).

export const TAVILY_MONTHLY = (() => {
  const n = Number(process.env.TAVILY_MONTHLY_SEARCHES);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 900;
})();

export function linkedinProjectFilter(raw = process.env.LINKEDIN_PROJECTS): Set<number> | null {
  const ids = (raw ?? '').split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return ids.length ? new Set(ids) : null;
}

export function linkedinAllowedFor(projectId: number): boolean {
  const f = linkedinProjectFilter();
  return !f || f.has(projectId);
}

/** A hónap (UTC) azonosítója és eltelt része (0–1). */
export function quotaMonth(now = new Date()): { month: string; fraction: number } {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return { month, fraction: Math.min(1, Math.max(0, (now.getTime() - start) / (end - start))) };
}

type Ledger = { total: number; byProject: Record<string, number>; exhausted?: boolean };
const key = (month: string) => `tavily_searches_${month}`;
const read = async (month: string): Promise<Ledger> => (await getMeta<Ledger>(key(month))) ?? { total: 0, byProject: {} };

async function linkedinProjectCount(): Promise<number> {
  const db = await getDb();
  const rows = await db.select({ id: projects.id, mode: projects.mode }).from(projects);
  const f = linkedinProjectFilter();
  return rows.filter((r) => r.mode !== 'upload' && r.mode !== 'talkwalker' && (!f || f.has(r.id))).length;
}

export async function tavilySearchAllowance(projectId: number, now = new Date()): Promise<number> {
  const { month, fraction } = quotaMonth(now);
  const l = await read(month);
  return searchAllowance({
    daily: TAVILY_MONTHLY, projects: await linkedinProjectCount(),
    usedTotal: l.total, usedProject: l.byProject[projectId] ?? 0, fraction, exhausted: l.exhausted, perRun: 1,
  });
}

/** Elindított keresések könyvelése (indításkor: a hibás hívás is kredit lehet). */
export async function recordTavilySearches(projectId: number, n: number, now = new Date()): Promise<void> {
  if (n <= 0) return;
  const { month } = quotaMonth(now);
  const l = await read(month);
  l.total += n;
  l.byProject[projectId] = (l.byProject[projectId] ?? 0) + n;
  await setMeta(key(month), l);
  console.log(trf("[linkedin] Tavily searches this month: {0}/{1}", l.total, TAVILY_MONTHLY));
}

export async function markTavilyQuotaExhausted(now = new Date()): Promise<void> {
  const { month } = quotaMonth(now);
  const l = await read(month);
  if (l.exhausted) return;
  await setMeta(key(month), { ...l, exhausted: true });
  console.warn(trf("[linkedin] the Tavily credits of the month are used up ({0} searches counted)", l.total));
}
