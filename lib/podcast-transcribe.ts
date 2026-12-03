// ---------------------------------------------------------------------------
// Podcastfigyelés: az epizódok átirata, és a kimondott említések kikeresése.
//
// 1. Felderítés: a projektek RSS-listájában lévő podcast-csatornák friss
//    epizódjai (hangfájl-melléklettel) bekerülnek a podcast_episodes táblába.
// 2. Átirat: a legfrissebbtől kezdve, napi perckerettel (PODCAST_DAILY_MINUTES)
//    és futásonkénti időkerettel. Egy epizód egyszer íródik át, akárhány
//    projekt figyeli.
// 3. Keresés: minden projekt, amely a csatornát figyeli, a saját szűrőjével
//    keres az átiratban. Ahol a kifejezés elhangzik, az a környezetével (±1
//    szakasz) és időbélyeggel kerül az említésbe; a kizáró és kötelező szavakat
//    is ebben a környezetben nézzük, nem a teljes adásban (egy órás beszélgetés
//    szinte mindent kimond egyszer).
//
// Az említés ugyanaz a sor, amelyet a leírás alapján már a gyűjtés is
// létrehozhatott (azonos externalId): az átirat frissíti, és újraelemzésre küldi.
// ---------------------------------------------------------------------------

import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { getDb, getMeta, setMeta } from '@/lib/db';
import { mentions, podcastEpisodes, projects, type TranscriptSegment } from '@/lib/db/schema';
import { fetchFeedCached } from '@/lib/connectors/rss';
import { projectFilter } from '@/lib/project-filter';
import { fold, hasTermFolded } from '@/lib/text-match';
import { formatTimestamp, showCommunity } from '@/lib/podcast-feed';
import { sttConfig, transcribeUrl } from '@/lib/stt';
import { truncate } from '@/lib/connectors/util';

type Project = typeof projects.$inferSelect;
type Episode = typeof podcastEpisodes.$inferSelect;

const num = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const LOOKBACK_DAYS = () => num(process.env.PODCAST_LOOKBACK_DAYS, 3);
const DAILY_MINUTES = () => num(process.env.PODCAST_DAILY_MINUTES, 600);
const MAX_EPISODE_MINUTES = () => num(process.env.PODCAST_MAX_EPISODE_MINUTES, 180);
const MAX_ATTEMPTS = 3;

const today = () => new Date().toISOString().slice(0, 10);
const usageKey = (d = today()) => `stt_minutes_${d}`;

export type Hit = { at: number; text: string; term?: string; queryIds: string[] };

/**
 * Találatok egy átiratban: azok a szakaszok, ahol egy kifejezés elhangzik,
 * a környezetükkel (előző + következő szakasz). Az egymásba érő környezetek
 * egy találattá olvadnak.
 */
export function findHits(segments: TranscriptSegment[], filter: ReturnType<typeof projectFilter>): Hit[] {
  const hits: Hit[] = [];
  let lastEnd = -1;
  for (let i = 0; i < segments.length; i++) {
    const seg = fold(segments[i].t);
    if (!filter.anchors.some((a) => hasTermFolded(seg, a))) continue;
    if (i <= lastEnd) continue; // már benne van az előző találat környezetében
    const from = Math.max(0, i - 1, lastEnd + 1), to = Math.min(segments.length - 1, i + 1);
    const text = segments.slice(from, to + 1).map((s) => s.t).join(' ');
    const m = filter.match(text);
    if (!m.ok) continue;
    hits.push({ at: segments[i].s, text, term: m.term, queryIds: m.queryIds });
    lastEnd = to;
  }
  return hits;
}

/** 1. Friss epizódok felvétele a projektek podcast-csatornáiból. */
export async function discoverEpisodes(): Promise<number> {
  const db = await getDb();
  const list = await db.select({ feeds: projects.rssFeeds }).from(projects);
  const feeds = [...new Set(list.flatMap((p) => p.feeds ?? []))];
  const since = Date.now() - LOOKBACK_DAYS() * 86400_000;
  let added = 0;
  for (const feed of feeds) {
    let items;
    try { items = await fetchFeedCached(feed); } catch { continue; }
    const rows = items
      .filter((m) => m.media && m.publishedAt.getTime() >= since)
      .map((m) => {
        const tooLong = (m.media!.durationSec ?? 0) > MAX_EPISODE_MINUTES() * 60;
        return {
          episodeKey: m.externalId,
          feedUrl: m.media!.feedUrl,
          show: m.media!.show,
          title: m.title ?? '',
          link: m.url ?? null,
          audioUrl: m.media!.url,
          publishedAt: m.publishedAt,
          durationSec: m.media!.durationSec ?? null,
          status: tooLong ? 'skipped' : 'pending',
          error: tooLong ? `hosszabb, mint ${MAX_EPISODE_MINUTES()} perc` : null,
        };
      });
    if (rows.length === 0) continue;
    const res = await db.insert(podcastEpisodes).values(rows).onConflictDoNothing().returning({ id: podcastEpisodes.id });
    added += res.length;
  }
  return added;
}

/** 3. Egy átírt epizód találatai minden projektben, amely figyeli a csatornát. */
export async function matchEpisode(ep: Episode): Promise<number> {
  if (!ep.segments?.length) return 0;
  const db = await getDb();
  const watching = (await db.select().from(projects)).filter((p: Project) => (p.rssFeeds ?? []).includes(ep.feedUrl));
  let written = 0;
  for (const project of watching) {
    const hits = findHits(ep.segments, projectFilter(project));
    if (hits.length === 0) continue;
    const lead = `🎧 ${hits.length} említés az adásban — ` + hits.slice(0, 3)
      .map((h) => `[${formatTimestamp(h.at)}] ${truncate(h.text, 260)}`).join(' … ');
    const body = hits.map((h) => `[${formatTimestamp(h.at)}] ${h.text}`).join('\n\n').slice(0, 20_000);
    const queryIds = [...new Set(hits.flatMap((h) => h.queryIds))];
    const row = {
      projectId: project.id,
      source: 'podcast',
      kind: 'article' as const,
      externalId: ep.episodeKey,
      url: ep.link ?? ep.audioUrl,
      title: ep.title,
      content: truncate(lead, 1000),
      author: ep.show,
      community: showCommunity(ep.show, ep.durationSec ?? undefined),
      publishedAt: ep.publishedAt,
      language: 'hu',
      engagementScore: 0,
      articleText: body,
      articleAt: new Date(),
      queryIds,
    };
    await db.insert(mentions).values(row).onConflictDoUpdate({
      target: [mentions.projectId, mentions.source, mentions.externalId],
      // Az átirat felülírja a leírásból készült szöveget, és az elemzés újrafut.
      set: { content: row.content, articleText: row.articleText, articleAt: row.articleAt, queryIds, analyzedAt: null },
    });
    written++;
  }
  return written;
}

export type TranscribeRun = {
  enabled: boolean; discovered: number; transcribed: number; failed: number;
  minutes: number; mentions: number; budgetLeft: number; pending: number;
};

/** A teljes kör: felderítés, átirat a kereten belül, találatok. */
export async function runTranscription(opts: { deadline: number }): Promise<TranscribeRun> {
  const cfg = sttConfig();
  const out: TranscribeRun = { enabled: cfg.enabled, discovered: 0, transcribed: 0, failed: 0, minutes: 0, mentions: 0, budgetLeft: 0, pending: 0 };
  out.discovered = await discoverEpisodes();
  const db = await getDb();

  if (cfg.enabled) {
    let used = (await getMeta<number>(usageKey())) ?? 0;
    while (Date.now() < opts.deadline && used < DAILY_MINUTES()) {
      const [ep] = await db.select().from(podcastEpisodes)
        .where(and(eq(podcastEpisodes.status, 'pending'), lt(podcastEpisodes.attempts, MAX_ATTEMPTS)))
        .orderBy(desc(podcastEpisodes.publishedAt)).limit(1);
      if (!ep) break;
      // A keretbe már bele nem férő epizód marad holnapra.
      const estimate = (ep.durationSec ?? 3600) / 60;
      if (used + estimate > DAILY_MINUTES() && used > 0) break;
      try {
        const { segments, minutes } = await transcribeUrl(ep.audioUrl);
        const [done] = await db.update(podcastEpisodes).set({
          status: 'done', segments, minutes, error: null, transcribedAt: new Date(), attempts: ep.attempts + 1,
        }).where(eq(podcastEpisodes.id, ep.id)).returning();
        used += minutes;
        await setMeta(usageKey(), used);
        out.transcribed++;
        out.minutes += minutes;
        out.mentions += await matchEpisode(done);
      } catch (e) {
        const attempts = ep.attempts + 1;
        await db.update(podcastEpisodes).set({
          attempts,
          status: attempts >= MAX_ATTEMPTS ? 'error' : 'pending',
          error: String((e as Error).message ?? e).slice(0, 500),
        }).where(eq(podcastEpisodes.id, ep.id));
        out.failed++;
        console.error(`[podcast] ${ep.show} – ${ep.title}:`, (e as Error).message);
      }
    }
    out.budgetLeft = Math.max(0, Math.round(DAILY_MINUTES() - used));
  }
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(podcastEpisodes).where(eq(podcastEpisodes.status, 'pending'));
  out.pending = Number(n);
  return out;
}

/** Az elmúlt napok állapota a podcastoldalhoz. */
export async function transcriptionStatus(projectFeeds: string[], days = 14) {
  const db = await getDb();
  const cfg = sttConfig();
  const since = new Date(Date.now() - days * 86400_000);
  const rows = projectFeeds.length === 0 ? [] : await db.select({
    status: podcastEpisodes.status,
    n: sql<number>`count(*)::int`,
    minutes: sql<number>`coalesce(sum(${podcastEpisodes.minutes}), 0)::float`,
  }).from(podcastEpisodes)
    .where(and(inArray(podcastEpisodes.feedUrl, projectFeeds), gte(podcastEpisodes.publishedAt, since)))
    .groupBy(podcastEpisodes.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, { n: Number(r.n), minutes: Number(r.minutes) }]));
  const recentErrors = projectFeeds.length === 0 ? [] : await db.select({
    show: podcastEpisodes.show, title: podcastEpisodes.title, error: podcastEpisodes.error,
  }).from(podcastEpisodes)
    .where(and(inArray(podcastEpisodes.feedUrl, projectFeeds), eq(podcastEpisodes.status, 'error'), gte(podcastEpisodes.publishedAt, since)))
    .orderBy(desc(podcastEpisodes.publishedAt)).limit(5);
  return {
    enabled: cfg.enabled,
    model: cfg.model,
    provider: cfg.baseUrl.replace(/^https?:\/\//, '').split('/')[0],
    days,
    done: by.done?.n ?? 0,
    pending: by.pending?.n ?? 0,
    errors: by.error?.n ?? 0,
    skipped: by.skipped?.n ?? 0,
    minutesDone: Math.round(by.done?.minutes ?? 0),
    usedToday: Math.round((await getMeta<number>(usageKey())) ?? 0),
    dailyBudget: DAILY_MINUTES(),
    recentErrors,
  };
}
