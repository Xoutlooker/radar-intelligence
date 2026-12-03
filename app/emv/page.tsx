import { tr, trf, uiLocale } from '@/lib/tr';
import Link from 'next/link';
import { AlertTriangle, Euro } from 'lucide-react';
import { getCurrentProject } from '@/lib/data';
import { emvReport, EMV_ASSUMPTIONS } from '@/lib/emv';
import { PageHeader, EmptyState, fmtNum } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { sourceLabel } from '@/lib/export-data';

export const metadata = { title: tr("Earned Media Value") };

const eur = (n: number) => `€${n.toLocaleString(uiLocale())}`;

export default async function EmvPage() {
  const t = await getT();
  const project = await getCurrentProject();
  if (!project) return <EmptyState message={tr("No project configured.")} />;
  const r = await emvReport(project.id, 30);
  const maxSource = Math.max(1, ...r.bySource.map((s) => s.emv));
  const maxDay = Math.max(1, ...r.daily.map((d) => d.emv));
  const estimatedShare = r.items ? Math.round(((r.items - r.withRealReach) / r.items) * 100) : 0;

  return (
    <>
      <PageHeader
        title={t('page.emv.title', 'Earned Media Value')}
        info={tr("An estimate of what your earned coverage would have cost to buy. It is deliberately conservative and fully transparent: real reach is used when a source provides it, otherwise impressions are estimated per source type; negative coverage is valued at zero and reported separately as exposure; and there is no arbitrary 'PR multiplier'. Every figure can be recomputed by hand from the assumptions shown at the bottom. Period: last 30 days.")}
        subtitle={tr("The question management always asks: what is this coverage worth? Here is a defensible answer — with every assumption on the table, because an EMV without its assumptions is just a number to argue about.")}
      />

      {/* Spiegazione in chiaro: senza, "€14.519" è un numero che nessuno sa difendere. */}
      <section className="panel mb-4 border-emerald-500/20 px-5 py-4">
        <p className="text-sm leading-relaxed text-slate-300">
          <strong className="text-slate-100">{t('emv.what', 'People are talking about you — and you did not pay for it.')}</strong>{' '}
          {t('emv.what.body', 'Journalists write articles, users post, communities discuss. All of that attention reached real people. If you had wanted the same attention through advertising, you would have had to buy it. This page estimates that bill: what your earned coverage would have cost as paid media.')}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-white/[0.03] px-3 py-2" title={tr("Every article and post about your topic in the period")}>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">1 · {t('emv.step1', 'The coverage')}</p>
            <p className="mt-0.5 text-sm text-slate-300">
              {fmtNum(r.items)} {t('emv.step1.body', 'pieces talking about your topic')}
            </p>
          </div>
          <div className="rounded-lg bg-white/[0.03] px-3 py-2" title={tr("How many people plausibly saw it: real reach where the source publishes it, a conservative estimate otherwise")}>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">2 · {t('emv.step2', 'How many saw it')}</p>
            <p className="mt-0.5 text-sm text-slate-300">
              {fmtNum(r.impressions)} {t('emv.step2.body', 'estimated views')}
            </p>
          </div>
          <div className="rounded-lg bg-emerald-500/[0.07] px-3 py-2" title={tr("Advertising is sold per thousand views (CPM). Same views, bought at a conservative market rate.")}>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">3 · {t('emv.step3', 'What it would have cost')}</p>
            <p className="mt-0.5 text-sm font-semibold text-emerald-300">
              {eur(r.emv)} {t('emv.step3.body', 'in advertising')}
            </p>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {t('emv.caveat', 'It is an estimate, not an invoice — and a deliberately cautious one: negative coverage is worth nothing here, and none of the inflating tricks of the old AVE metric are applied. The full method is at the bottom of the page.')}
        </p>
      </section>

      {r.items === 0 ? (
        <EmptyState message={tr("No coverage in the last 30 days yet.")} />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="panel border-emerald-500/30 px-4 py-3"
              title={tr("Estimated cost of buying the equivalent attention, over the last 30 days")}>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Earned media value")}</p>
              <p className="mt-1 text-2xl font-bold text-emerald-300">{eur(r.emv)}</p>
              <p className="text-xs text-slate-500">{tr("last ")}{r.days} {tr("days")}</p>
            </div>
            <div className="panel px-4 py-3" title={tr("Total estimated impressions across all coverage in the period")}>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Impressions")}</p>
              <p className="mt-1 text-2xl font-bold">{fmtNum(r.impressions)}</p>
              <p className="text-xs text-slate-500">{fmtNum(r.items)} {tr("pieces of coverage")}</p>
            </div>
            <div className="panel px-4 py-3"
              title={tr("Negative coverage is valued at zero: it is exposure, not value. Shown here so it is never hidden inside the total.")}>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Negative exposure")}</p>
              <p className="mt-1 text-2xl font-bold text-red-300">{fmtNum(r.negativeImpressions)}</p>
              <p className="text-xs text-slate-500">{fmtNum(r.negativeItems)} {tr("pieces · valued at €0")}</p>
            </div>
            <div className="panel px-4 py-3"
              title={tr("Share of coverage where impressions had to be estimated because the source does not publish real reach")}>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">{tr("Estimated reach")}</p>
              <p className="mt-1 text-2xl font-bold">{estimatedShare}%</p>
              <p className="text-xs text-slate-500">{fmtNum(r.withRealReach)} {tr("had real reach")}</p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel px-5 py-4">
              <h2 className="mb-1 text-sm font-semibold text-slate-300">{tr("Where the value comes from")}</h2>
              <p className="mb-3 text-[11px] text-slate-500">{tr("By source, over the period.")}</p>
              <ul className="flex flex-col gap-1.5 text-xs">
                {r.bySource.slice(0, 10).map((s) => (
                  <li key={s.source} className="flex items-center gap-2"
                    title={trf("{0}: {1} from {2} pieces and {3} estimated impressions", sourceLabel(s.source), eur(s.emv), fmtNum(s.items), fmtNum(s.impressions))}>
                    <Link href={`/source/${s.source}`} className="w-32 shrink-0 truncate text-slate-300 hover:text-sky-300">
                      {sourceLabel(s.source)}
                    </Link>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
                      <span className="block h-full rounded-full bg-emerald-400/70"
                        style={{ width: `${Math.round((s.emv / maxSource) * 100)}%` }} />
                    </span>
                    <span className="w-20 shrink-0 text-right tabular-nums text-slate-400">{eur(s.emv)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="panel px-5 py-4">
              <h2 className="mb-1 text-sm font-semibold text-slate-300">{tr("Value earned day by day")}</h2>
              <p className="mb-3 text-[11px] text-slate-500">{tr("Spikes mark the days that paid off.")}</p>
              <div className="flex h-32 items-end gap-0.5">
                {r.daily.map((d) => (
                  <span key={d.day} className="flex-1" title={`${d.day}: ${eur(d.emv)}`}>
                    <span className="block rounded-t bg-emerald-500/60"
                      style={{ height: `${Math.max(2, (d.emv / maxDay) * 120)}px` }} />
                  </span>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-slate-600">
                {r.daily[0]?.day} → {r.daily[r.daily.length - 1]?.day}
              </p>
            </section>
          </div>

          <section className="panel mt-4 px-5 py-4">
            <h2 className="mb-1 text-sm font-semibold text-slate-300">{tr("Top earning coverage")}</h2>
            <p className="mb-3 text-[11px] text-slate-500">{tr("The pieces that generated most of the value — click to open.")}</p>
            <ul className="flex flex-col gap-1 text-xs">
              {r.top.map((t) => (
                <li key={t.id} className="flex items-center gap-2">
                  <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-emerald-300">{eur(t.emv)}</span>
                  <Link href={`/listening?ids=${t.id}`} className="min-w-0 flex-1 truncate text-slate-300 hover:text-sky-300"
                    title={trf("{0}\n{1} · {2} · {3} estimated impressions{4}", t.title, sourceLabel(t.source), t.date, fmtNum(t.impressions), t.sentiment ? ` · ${t.sentiment}` : '')}>
                    {t.title}
                  </Link>
                  <span className="shrink-0 text-slate-600">{sourceLabel(t.source)}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Le assunzioni: senza queste, un EMV è solo un numero su cui litigare. */}
          <section className="panel mt-4 border-amber-500/25 px-5 py-4">
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-300">
              <AlertTriangle className="size-4" /> {tr("How this is calculated — and why you should read it")}
            </h2>
            <p className="mb-3 text-xs leading-relaxed text-slate-400">
              {tr("EMV is an")} <strong className="text-slate-300">{tr("estimate")}</strong>{tr(", not an accounting figure. Anyone selling it as a precise number is bluffing. These are the rules used here, so you can defend — or challenge — every euro:")}
            </p>
            <ul className="flex flex-col gap-1.5 text-xs text-slate-400">
              <li><Euro className="mr-1 inline size-3 text-emerald-400" />
                <strong className="text-slate-300">{tr("Formula:")}</strong> {tr("impressions ÷ 1,000 × CPM × sentiment factor, summed over every piece.")}
              </li>
              <li>• <strong className="text-slate-300">{tr("Impressions:")}</strong> {tr("the real reach when the source publishes it (")}{fmtNum(r.withRealReach)} {tr("pieces here); otherwise")} {fmtNum(EMV_ASSUMPTIONS.newsBaseImpressions)} {tr("per news article, or engagement ×")} {EMV_ASSUMPTIONS.socialEngagementMultiplier} {tr("for social posts.")}
              </li>
              <li>• <strong className="text-slate-300">{tr("CPM:")}</strong> €{EMV_ASSUMPTIONS.cpmNews} {tr("for news, €")}{EMV_ASSUMPTIONS.cpmSocial} {tr("for social — conservative market rates.")}
              </li>
              <li>• <strong className="text-slate-300">{tr("Sentiment:")}</strong> {tr("positive ×")}{EMV_ASSUMPTIONS.factorPositive}{tr(", neutral ×")}{EMV_ASSUMPTIONS.factorNeutral}{tr(", negative ×")}{EMV_ASSUMPTIONS.factorNegative} {tr("— negative coverage produces no value, so it is excluded from the total and reported as exposure instead.")}
              </li>
              <li>• <strong className="text-slate-300">{tr("No PR multiplier:")}</strong> {tr("the classic AVE ×3 “editorial credibility” bonus is not applied. It has no evidence behind it.")}</li>
            </ul>
          </section>
        </>
      )}
    </>
  );
}
