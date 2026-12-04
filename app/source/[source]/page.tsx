import { tr, trf } from '@/lib/tr';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { getCurrentProject } from '@/lib/data';
import { sourceDeepDive } from '@/lib/deepdive';
import { SOURCE_META } from '@/lib/connectors';
import { sourceColor, sourceLabel } from '@/lib/source-label';
import { PageHeader, KpiCard, MentionCard, EmptyState, fmtNum } from '@/components/ui';
import { SourceVolumeCompare, SentimentCompareBars } from '@/components/deepdive-charts';

// Deep-dive per fonte: lente su un singolo canale, sempre confrontato col
// totale del progetto (stessi dati, quindi coerenza numerica garantita).

export const metadata = { title: tr("Source deep-dive") };

const sentLabel = (v: number | null) =>
  v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;

const DOW = [tr("Sunday"), tr("Monday"), tr("Tuesday"), tr("Wednesday"), tr("Thursday"), tr("Friday"), tr("Saturday")];

const sentDot = (v: number) => (v > 0.15 ? 'text-emerald-400' : v < -0.15 ? 'text-red-400' : 'text-slate-400');

export default async function SourceDeepDivePage({ params }: {
  params: Promise<{ source: string }>;
}) {
  const { source } = await params;
  // Nessun rifiuto per "fonte sconosciuta": un progetto nato da file porta
  // canali che nessun connettore produce, e hanno diritto alla stessa analisi.
  const meta = {
    label: sourceLabel(source),
    color: sourceColor(source),
    note: SOURCE_META[source]?.note,
  };
  const project = await getCurrentProject();
  if (!project) return <EmptyState message={tr("No project configured.")} />;

  const d = await sourceDeepDive(project.id, source);

  return (
    <>
      <PageHeader
        title={trf("Deep-dive: {0}", meta.label)}
        subtitle={trf("How the conversation on {0} compares with the whole project — same data, filtered by channel", meta.label)}
        info={
          <>
            <p className="mb-1 font-semibold">{tr("What is this?")}</p>
            <p>{tr("A focused view of a single channel. Every number here is a subset of the project totals: the same mentions, filtered by source and compared with the whole, so figures always add up.")}</p>
          </>
        }
      />

      {meta.note && (
        <div className="mb-4 flex max-w-3xl items-start gap-2 rounded-lg border border-sky-500/25 bg-sky-500/5 px-4 py-3 text-xs leading-relaxed text-slate-300">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-400" />
          <p><span className="font-semibold text-sky-300">{tr("How this data is collected:")}</span> {meta.note}</p>
        </div>
      )}

      {d.kpi.src7 === 0 && d.latest.length === 0 ? (
        <EmptyState message={trf("No mentions from {0} yet. If the source is enabled in Settings → Sources, data will appear after the next refresh.", meta.label)} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div title={trf("Mentions collected from {0} in the last 7 days: {1} — that is {2}% of the {3} mentions of the whole project in the same window.", meta.label, fmtNum(d.kpi.src7), (d.kpi.share * 100).toFixed(1), fmtNum(d.kpi.all7))}>
              <KpiCard label={trf("Mentions 7d · {0}", meta.label)} value={fmtNum(d.kpi.src7)}
                hint={trf("{0}% of the project's {1}", (d.kpi.share * 100).toFixed(1), fmtNum(d.kpi.all7))} />
            </div>
            <div title={tr("Average AI sentiment of this channel's analyzed mentions in the last 7 days, on a −1 (very negative) to +1 (very positive) scale — next to the whole project's average for comparison.")}>
              <KpiCard label={tr("Avg sentiment · channel")} value={sentLabel(d.kpi.avgSentimentSrc)}
                hint={trf("whole project: {0}", sentLabel(d.kpi.avgSentimentAll))} />
            </div>
            <div title={trf("Distinct authors who posted on {0} in the last 7 days.", meta.label)}>
              <KpiCard label={tr("Active authors 7d")} value={fmtNum(d.kpi.authors7)}
                hint={tr("distinct authors on this channel")} />
            </div>
            <div title={tr("Different topics the AI detected on this channel in the last 30 days.")}>
              <KpiCard label={tr("Topics 30d")} value={fmtNum(d.topics.length)}
                hint={tr("topics detected on this channel")} />
            </div>
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={tr("Bars: this channel's daily mentions. Grey area: the whole project. Hover a day for the channel's share.")}>
                {tr("Volume: channel vs whole project (14 days)")}
              </h2>
              <SourceVolumeCompare data={d.volume} color={meta.color} label={meta.label} />
            </section>

            <section className="panel px-5 py-4">
              <h2 className="mb-3 text-sm font-semibold text-slate-300"
                title={tr("Sentiment split of this channel's analyzed mentions vs the whole project, last 7 days.")}>
                {tr("Sentiment: channel vs whole project (7 days)")}
              </h2>
              <SentimentCompareBars src={d.sentimentSrc} all={d.sentimentAll} label={meta.label} />
            </section>
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={tr("Topics found on this channel in the last 30 days. The bar shows how much of each topic's total conversation happens on this channel.")}>
                {tr("Channel topics (30 days)")}
              </h2>
              {d.topics.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-600">{tr("No topics analyzed yet on this channel.")}</p>
              ) : (
                <ul className="flex flex-col gap-1.5 text-xs">
                  {d.topics.map((t) => {
                    const pct = t.nAll > 0 ? Math.round((t.nSrc / t.nAll) * 100) : 0;
                    return (
                      <li key={t.topic} className="flex items-center gap-2">
                        <Link href={`/listening?fonte=${source}&q=${encodeURIComponent(t.topic)}`}
                          className="w-44 shrink-0 truncate text-slate-300 hover:text-sky-300" title={trf("See \"{0}\" mentions on {1}", t.topic, meta.label)}>
                          {t.topic}
                        </Link>
                        <div className="h-2.5 flex-1 overflow-hidden rounded bg-white/5"
                          title={trf("{0} of the {1} project mentions on this topic are on {2} ({3}%)", t.nSrc, t.nAll, meta.label, pct)}>
                          <div className="h-full rounded" style={{ width: `${pct}%`, background: meta.color }} />
                        </div>
                        <span className="w-20 shrink-0 text-right text-slate-500">{t.nSrc}/{t.nAll} · {pct}%</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={tr("The authors posting most on this channel in the last 30 days. Click one to see their posts.")}>
                {tr("Top authors on")} {meta.label} {tr("(30 days)")}
              </h2>
              {d.authors.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-600">{tr("No authors recorded on this channel.")}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {d.authors.map((a) => (
                    <Link key={a.author}
                      href={`/listening?fonte=${source}&autore=${encodeURIComponent(a.author)}`}
                      className="rounded bg-white/5 px-2 py-1 text-slate-300 transition hover:bg-sky-500/15 hover:text-sky-300"
                      title={trf("{0} posts on {1}{2}", a.n, meta.label, a.avgSent !== null ? trf(" · avg sentiment {0}", sentLabel(a.avgSent)) : '')}>
                      {a.author} <span className="text-slate-500">×{a.n}</span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={tr("Topics accelerating on this channel: mentions in the last 7 days compared with this channel's weekly average of the previous 14 days. NEW = the topic did not appear before.")}>
                {tr("Emerging on")} {meta.label} <span className="font-normal text-slate-500">{tr("(7 days)")}</span>
              </h2>
              {d.emerging.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-600"
                  title={tr("Needs at least 2 mentions of a topic in the last 7 days on this channel — and topics come from the AI analysis.")}>
                  {tr("No accelerating topics detected yet on this channel.")}</p>
              ) : (
                <ul className="flex flex-col gap-1.5 text-xs">
                  {d.emerging.map((t) => (
                    <li key={t.topic} className="flex items-center gap-2">
                      <Link href={`/listening?fonte=${source}&q=${encodeURIComponent(t.topic)}`}
                        className="flex-1 truncate text-slate-300 hover:text-sky-300"
                        title={trf("See \"{0}\" mentions on {1}", t.topic, meta.label)}>{t.topic}</Link>
                      {t.nPrev === 0 ? (
                        <span className="rounded-full bg-violet-500/15 px-2 py-0.5 font-semibold text-violet-300"
                          title={trf("\"{0}\" appeared on {1} for the first time this week: {2} mentions in the last 7 days, none in the previous 14.", t.topic, meta.label, t.nNow)}>
                          {tr("NEW")}
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300"
                          title={trf("{0} mentions in the last 7 days vs a weekly average of {1} in the previous 14 days → growing {2}×.", t.nNow, (t.nPrev / 2).toFixed(1), t.growth.toFixed(1))}>
                          ↑ {t.growth.toFixed(1)}×
                        </span>
                      )}
                      <span className="w-8 text-right text-slate-500" title={trf("{0} mentions in the last 7 days", t.nNow)}>{t.nNow}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={tr("The channel's personality, computed from the last 30 days of its mentions: when it is most active, which languages it speaks, whether few voices dominate it, and how relevant its content is to your topic.")}>
                {tr("Channel identity")} <span className="font-normal text-slate-500">{tr("(30 days)")}</span>
              </h2>
              <ul className="flex flex-col gap-2.5 text-xs">
                <li title={d.character.peak
                  ? trf("The hour with the most posts in the last 30 days (Europe/Rome): {0} {1}:00–{2}:00, {3} mentions. Useful to time your publishing.", DOW[d.character.peak.dow], d.character.peak.hour, d.character.peak.hour + 1, d.character.peak.n)
                  : tr("Not enough data yet.")}>
                  <p className="text-slate-500">{tr("Most active moment")}</p>
                  <p className="font-semibold text-slate-200">
                    {d.character.peak ? `${DOW[d.character.peak.dow]} · ${String(d.character.peak.hour).padStart(2, '0')}:00` : '—'}
                  </p>
                </li>
                <li title={tr("Languages of this channel's mentions in the last 30 days, most frequent first.")}>
                  <p className="text-slate-500">{tr("Languages")}</p>
                  <p className="font-semibold uppercase text-slate-200">
                    {d.character.languages.length
                      ? d.character.languages.map((l) => l.language).join(' · ')
                      : '—'}
                  </p>
                </li>
                <li title={d.character.top3Share !== null
                  ? trf("The 3 most active authors wrote {0}% of the channel's posts ({1} posts with a known author in 30 days). Above ~50% the conversation depends on a handful of voices; below, it is broadly distributed.", Math.round(d.character.top3Share * 100), d.character.authorsTotal)
                  : tr("No authors recorded on this channel.")}>
                  <p className="text-slate-500">{tr("Voice concentration")}</p>
                  <p className="font-semibold text-slate-200">
                    {d.character.top3Share !== null
                      ? trf("top 3 authors = {0}% {1}", Math.round(d.character.top3Share * 100), d.character.top3Share > 0.5 ? tr("· few voices dominate") : tr("· distributed"))
                      : '—'}
                  </p>
                </li>
                <li title={d.character.relevanceSrc !== null
                  ? tr("Average AI relevance (1–5 stars) of this channel's content vs the whole project, last 30 days. Higher = this channel talks more precisely about your topic.")
                  : tr("Relevance stars appear after the AI analysis.")}>
                  <p className="text-slate-500">{tr("Relevance to your topic")}</p>
                  <p className="font-semibold text-slate-200">
                    {d.character.relevanceSrc !== null
                      ? <>★ {d.character.relevanceSrc.toFixed(1)} <span className="font-normal text-slate-500">{tr("vs ★")} {d.character.relevanceAll?.toFixed(1) ?? '—'} {tr("project")}</span></>
                      : '—'}
                  </p>
                </li>
              </ul>
            </section>

            <section className="panel px-5 py-4">
              <h2 className="mb-2 text-sm font-semibold text-slate-300"
                title={trf("Topics where {0}'s average sentiment differs most from every other source combined (last 30 days, at least 3 analyzed mentions on each side). This is where the channel sees the story differently.", meta.label)}>
                {tr("Where")} {meta.label} {tr("disagrees ")}<span className="font-normal text-slate-500">{tr("(30 days)")}</span>
              </h2>
              {d.disagreements.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-600"
                  title={tr("Needs at least 3 AI-analyzed mentions of the same topic both on this channel and elsewhere.")}>
                  {tr("No significant sentiment gaps with the rest of the project.")}</p>
              ) : (
                <ul className="flex flex-col gap-2 text-xs">
                  {d.disagreements.map((t) => (
                    <li key={t.topic} className="flex items-center gap-2"
                      title={trf("\"{0}\": on {1} the average AI sentiment is {2} ({3} mentions), on every other source {4} ({5} mentions). Scale −1 (very negative) to +1 (very positive).", t.topic, meta.label, sentLabel(t.sSrc), t.nSrc, sentLabel(t.sRest), t.nRest)}>
                      <Link href={`/listening?fonte=${source}&q=${encodeURIComponent(t.topic)}`}
                        className="flex-1 truncate text-slate-300 hover:text-sky-300"
                        title={trf("See \"{0}\" mentions on {1}", t.topic, meta.label)}>{t.topic}</Link>
                      <span className={`font-semibold ${sentDot(t.sSrc)}`}
                        title={trf("{0}: average sentiment {1} over {2} mentions", meta.label, sentLabel(t.sSrc), t.nSrc)}>{sentLabel(t.sSrc)}</span>
                      <span className="text-slate-600" title={tr("compared with")}>vs</span>
                      <span className={`font-semibold ${sentDot(t.sRest)}`}
                        title={trf("All other sources: average sentiment {0} over {1} mentions", sentLabel(t.sRest), t.nRest)}>{sentLabel(t.sRest)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="panel px-5 py-4">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-slate-300">{tr("Latest from")} {meta.label}</h2>
              <Link href={`/listening?fonte=${source}`} className="text-xs text-sky-400 hover:text-sky-300">
                {tr("all ")}{meta.label} {tr("mentions →")}
              </Link>
            </div>
            <div className="flex flex-col gap-2">
              {d.latest.length
                ? d.latest.map((m) => <MentionCard key={m.id} m={m} />)
                : <EmptyState message={tr("No mentions yet.")} />}
            </div>
          </section>
        </>
      )}
    </>
  );
}
