import { tr, trf, uiLocale } from '@/lib/tr';
import { NextResponse } from 'next/server';
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, PageNumber, Packer,
  Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { getCurrentProject } from '@/lib/data';
import { briefToBlocks, collectExportData, parseExportOptions, parseStudioIds, slugify, sourceLabel, todayStamp, sentimentWord } from '@/lib/export-data';
import { resolveStudioBlocks } from '@/lib/studio';
import { AI_DISCLOSURE_LONG, AI_DISCLOSURE_META, AI_DISCLOSURE_SHORT } from '@/lib/ai-disclosure';
import {
  cannotSayTitle, channelGrid, channelTitle, competitiveGrid, competitiveTitle, findingGrid, kpiGrid, kpiTitle,
  overallLabel, peaksLine, periodLine, reliabilityTitle, verdictGroups,
} from '@/lib/kpi-export';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const ACCENT = '0284C7';

function h1(text: string) {
  return new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 160 }, children: [new TextRun({ text, color: ACCENT })] });
}
function h2(text: string) {
  return new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 }, children: [new TextRun({ text })] });
}
function p(text: string, opts: { bold?: boolean; size?: number; muted?: boolean } = {}) {
  return new Paragraph({
    spacing: { after: 100 },
    children: [new TextRun({ text, bold: opts.bold, size: opts.size, color: opts.muted ? '64748B' : undefined })],
  });
}
function bullet(text: string) {
  return new Paragraph({ text, bullet: { level: 0 }, spacing: { after: 60 } });
}

function table(headers: string[], rows: string[][]) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'D8DEE9' };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((t) => new TableCell({
          shading: { fill: '16203C' },
          borders: { top: border, bottom: border, left: border, right: border },
          children: [new Paragraph({ children: [new TextRun({ text: t, bold: true, color: 'FFFFFF', size: 18 })] })],
        })),
      }),
      ...rows.map((r) => new TableRow({
        children: r.map((t) => new TableCell({
          borders: { top: border, bottom: border, left: border, right: border },
          children: [new Paragraph({ children: [new TextRun({ text: t, size: 18 })] })],
        })),
      })),
    ],
  });
}

export async function GET(req: Request) {
  const project = await getCurrentProject();
  if (!project) return NextResponse.json({ error: tr("no project") }, { status: 404 });
  const url = new URL(req.url);
  const { sections, days } = parseExportOptions(url);
  const has = (s: string) => sections.has(s as never);
  const [data, studio] = await Promise.all([
    collectExportData(project, days),
    resolveStudioBlocks(project.id, parseStudioIds(url)),
  ]);
  const today = new Date().toLocaleDateString(uiLocale(), { dateStyle: 'full' });

  const kpi = data.dashboard.kpi;
  const sentimentLabel = kpi.avgSentiment === null ? tr("awaiting analysis")
    : kpi.avgSentiment > 0.15 ? tr('positive') : kpi.avgSentiment < -0.15 ? tr('negative') : tr('neutral');
  const totalBench = data.benchmark.reduce((s, r) => s + r.total, 0);

  const children: (Paragraph | Table)[] = [
    // Copertina
    new Paragraph({ spacing: { before: 2400, after: 200 }, alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'RADAR', bold: true, size: 28, color: ACCENT }), new TextRun({ text: tr("  ·  By Scognamiglio 2026"), size: 18, color: '64748B' })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: project.name, bold: true, size: 56 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: tr("Media intelligence report"), size: 26, color: '64748B' })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: today, size: 22, color: '64748B' })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 2400 }, children: [new TextRun({ text: trf("Data from the last {0} days · Query: {1}", days, project.keywords.join(', ')), size: 20, color: '64748B' })] }),
  ];

  if (has('kpi')) {
    children.push(
      h1(tr("At a glance")),
      bullet(trf("{0}  mentions in the last 7 days from {1} active sources", kpi.total7.toLocaleString(uiLocale()), kpi.sources)),
      bullet(trf("Overall sentiment: {0}{1}", sentimentLabel, kpi.avgSentiment !== null ? trf(" (score {0})", kpi.avgSentiment.toFixed(2)) : '')),
      bullet(trf("{0} topics detected, {1} recent alerts", data.dashboard.topTopics.length, data.alerts.length)),
    );
  }

  // KPI standard, con le formule
  if (has('kpiStandard') && data.standard.raw.cur.n > 0) {
    const k = data.standard;
    const g = kpiGrid(k, data.reliability);
    children.push(h1(kpiTitle(k.lang)), p(periodLine(k), { muted: true, size: 16 }), table(g.headers, g.rows));
    for (const n of k.notes) children.push(p(n, { muted: true, size: 16 }));
    children.push(h2(k.lang === 'it' ? 'Formule e note' : tr("Formulas and notes")));
    for (const x of k.kpis.filter((y) => y.formula || y.note)) {
      children.push(bullet(`${x.label}: ${[x.formula, x.note].filter(Boolean).join(' · ')}`));
    }
    if (k.channels.length) {
      const ch = channelGrid(k);
      children.push(h2(channelTitle(k.lang)), table(ch.headers, ch.rows));
    }
    const peaks = peaksLine(k);
    if (peaks) children.push(p(peaks));
    if (k.competitive.length) {
      const cg = competitiveGrid(k);
      children.push(h2(competitiveTitle(k.lang)), table(cg.headers, cg.rows));
    }
  }

  // Affidabilità dei dati (analisi critica L1)
  if (has('reliability') && data.standard.raw.cur.n > 0) {
    const r = data.reliability;
    const lang = data.standard.lang;
    children.push(h1(reliabilityTitle(lang)), p(`${overallLabel(r, lang)} — ${r.overallReason}`, { bold: true }));
    if (r.cannotSay.length) {
      children.push(h2(cannotSayTitle(lang)));
      for (const c of r.cannotSay) children.push(bullet(c));
    }
    if (r.findings.length) {
      const g = findingGrid(r, lang);
      children.push(table(g.headers, g.rows));
    }
    for (const grp of verdictGroups(r, lang)) {
      children.push(h2(grp.title));
      for (const item of grp.items) children.push(bullet(item));
    }
  }

  // Health Index (market + brand + confronto)
  if (has('health') && data.health.theme.total > 0) {
    children.push(h1(trf("Market Health Index — {0}/100 ({1})", data.health.theme.score, sentimentWord(data.health.theme.grade))));
    children.push(table(
      [tr("Metric"), tr("Value (0-100)"), tr("Weight")],
      data.health.theme.components.map((c) => [c.label, String(c.value), `${Math.round(c.weight * 100)}%`]),
    ));
    if (data.health.brand) {
      const b = data.health.brand;
      children.push(h2(trf("Brand health — {0}: {1}/100 ({2}), {3}{4} vs market", b.name, b.health.score, sentimentWord(b.health.grade), b.health.score - data.health.theme.score >= 0 ? '+' : '', b.health.score - data.health.theme.score)));
      children.push(table(
        [tr("Metric"), tr("Value (0-100)"), tr("Weight")],
        b.health.components.map((c) => [c.label, String(c.value), `${Math.round(c.weight * 100)}%`]),
      ));
    }
    if (data.health.compare.length > 1) {
      children.push(h2(tr("Health ranking — your brand vs competitors")));
      children.push(table(
        [tr("Entity"), tr("Health score"), tr("Mentions"), tr("Your brand")],
        data.health.compare.map((c) => [c.name, String(c.score), String(c.total), c.isBrand ? tr('yes') : '']),
      ));
    }
  }

  // Emerging trends
  if (has('trends') && data.trends.length) {
    children.push(h1(tr("Emerging trends (last 24 hours)")));
    for (const t of data.trends.slice(0, 6)) {
      children.push(bullet(trf("×{0} {1} — {2} mentions/24h{3}", t.score.toFixed(0), t.topic, t.n24, t.explanation ? `: ${t.explanation}` : '')));
    }
  }

  // Brief più recente
  if (has('brief') && data.briefs[0]) {
    children.push(h1(trf("Daily brief — {0}", new Date(data.briefs[0].briefDate).toLocaleDateString(uiLocale()))));
    for (const b of briefToBlocks(data.briefs[0].content)) {
      if (b.type === 'h2') children.push(h2(b.text));
      else if (b.type === 'bullet') children.push(bullet(b.text));
      else children.push(p(b.text));
    }
  }

  // Temi
  if (has('topics') && data.dashboard.topTopics.length) {
    children.push(h1(tr("Top topics (7 days)")));
    children.push(table([tr("Topic"), tr("Mentions")], data.dashboard.topTopics.map((t) => [t.topic, String(t.n)])));
  }

  // Semantic constellation
  if (has('constellation') && data.constellation.nodes.length) {
    children.push(h1(tr("Semantic constellation — key terms")));
    children.push(table(
      [tr("Term"), tr("Frequency"), tr("Avg sentiment")],
      data.constellation.nodes.map((n) => [n.term, String(n.freq), n.sentiment.toFixed(2)]),
    ));
    if (data.constellation.edges.length) {
      children.push(h2(tr("Strongest co-occurrences")));
      for (const e of data.constellation.edges.slice(0, 15)) {
        children.push(bullet(trf("{0} + {1} — appear together {2}×", e.a, e.b, e.weight)));
      }
    }
  }

  // Author pyramid
  if (has('pyramid') && data.pyramid.tiers.length) {
    children.push(h1(trf("Author influence pyramid — top tier holds {0}% of reach", data.pyramid.topConcentration)));
    children.push(table(
      [tr("Tier"), tr("Authors"), tr("Share of reach"), tr("Examples")],
      data.pyramid.tiers.map((t) => [t.label, String(t.authors), `${t.sharePct}%`, t.examples.join(', ')]),
    ));
  }

  // Influencer network
  if (has('network') && data.network.nodes.length) {
    children.push(h1(tr("Influencer network — top voices by community")));
    children.push(table(
      [tr("Author"), tr("Focus topic"), tr("Posts"), tr("Engagement")],
      [...data.network.nodes].sort((a, b) => b.engagement - a.engagement).slice(0, 25)
        .map((n) => [n.label, n.community, String(n.posts), n.engagement.toLocaleString(uiLocale())]),
    ));
  }

  // Conversation flow
  if (has('flow') && data.flow.links.length) {
    const lbl = new Map(data.flow.nodes.map((n) => [n.key, n.label]));
    children.push(h1(tr("Conversation flow — Source → Topic → Sentiment")));
    children.push(table(
      [tr("From"), tr("To"), tr("Mentions")],
      [...data.flow.links].sort((a, b) => b.value - a.value).slice(0, 25)
        .map((l) => [String(lbl.get(l.source) ?? l.source), String(lbl.get(l.target) ?? l.target), String(l.value)]),
    ));
  }

  // Momentum quadrant
  if (has('momentum') && data.momentum.length) {
    children.push(h1(tr("Momentum quadrant — topics by volume × acceleration")));
    children.push(table(
      [tr("Topic"), tr("Volume"), tr("Acceleration"), tr("Quadrant")],
      [...data.momentum].sort((a, b) => b.volume - a.volume).map((p) => [
        p.topic, String(p.volume), `${p.acceleration > 0 ? '+' : ''}${p.acceleration}%`, sentimentWord(p.quadrant),
      ]),
    ));
  }

  // Emotion radar
  if (has('emotions') && data.emotions.length) {
    children.push(h1(tr("Emotion radar — emotional fingerprint (30 days)")));
    children.push(table(
      [tr("Emotion"), tr("Mentions"), tr("Share")],
      data.emotions.map((e) => [sentimentWord(e.emotion), String(e.value), `${e.share}%`]),
    ));
  }

  // Geographic map
  if (has('geo') && data.geo.length) {
    children.push(h1(tr("Geographic map — conversation by area (language-inferred)")));
    children.push(table(
      [tr("Area / language"), tr("Mentions"), tr("Share"), tr("Avg sentiment")],
      data.geo.map((g) => [
        g.country, String(g.volume), `${g.share}%`,
        g.sentiment === null ? '—' : g.sentiment.toFixed(2),
      ]),
    ));
  }

  // Share of Voice over time (riassunto per entità)
  if (has('sov') && data.sov.entities.length) {
    const totals = data.sov.entities.map((e) => ({ e, n: data.sov.days.reduce((s, d) => s + Number(d[e] ?? 0), 0) }));
    const grand = totals.reduce((s, t) => s + t.n, 0) || 1;
    children.push(h1(tr("Share of Voice over time (30 days)")));
    children.push(table(
      [tr("Entity"), tr("Mentions"), tr("Share of voice")],
      totals.sort((a, b) => b.n - a.n).map((t) => [t.e, String(t.n), `${((t.n / grand) * 100).toFixed(1)}%`]),
    ));
  }

  // Benchmark
  if (has('benchmark') && data.benchmark.length) {
    children.push(h1(tr("Benchmark — share of voice (14 days)")));
    children.push(table(
      [tr("Entity"), tr("Mentions"), tr("Share of voice"), tr("Avg sentiment")],
      data.benchmark.map((r) => [
        r.entity.name, String(r.total),
        totalBench ? `${((r.total / totalBench) * 100).toFixed(1)}%` : '—',
        r.avgSentiment === null ? '—' : r.avgSentiment.toFixed(2),
      ]),
    ));
  }

  // Audience
  if (has('audience') && data.audience.communities.length) {
    children.push(h1(tr("Audience — where the conversation happens")));
    children.push(table(
      [tr("Community"), tr("Source"), tr("Mentions")],
      data.audience.communities.slice(0, 10).map((c) => [c.community ?? '—', sourceLabel(c.source), String(c.n)]),
    ));
    children.push(h2(tr("Conversation languages")));
    const langs = data.audience.languages.map((l) => `${l.language.toUpperCase()} (${l.n})`).join(' · ');
    children.push(p(langs || '—'));
  }

  // Top contenuti
  if (has('content') && data.ratings.length) {
    children.push(h1(tr("Top content by engagement (7 days)")));
    children.push(table(
      [tr("Content"), tr("Source"), tr("Engagement"), tr("AI score"), tr("Risk")],
      data.ratings.slice(0, 12).map((r) => [
        (r.title || r.content).slice(0, 90), sourceLabel(r.source),
        String(Math.round(r.engagementScore)),
        r.quality ? String(r.quality.score) : '—', r.quality?.risk ?? '—',
      ]),
    ));
  }

  // Point of View
  if (has('pov') && data.pov.pov) {
    const pv = data.pov.pov;
    children.push(h1(tr("Point of View")));
    children.push(p(pv.headline, { bold: true, size: 26 }));
    for (const par of pv.intro ?? []) children.push(p(par.text));
    for (const [i, b] of pv.blocks.entries()) {
      children.push(h2(`${i + 1}. ${b.title}`));
      children.push(p(trf("{0} · {1} confidence", b.kind, b.confidence), { muted: true, size: 18 }));
      if (b.stats.length) {
        children.push(table([tr("Figure"), tr("What it measures")], b.stats.map((s) => [s.value, s.label])));
      }
      children.push(p(b.body));
    }
    if (pv.counterSignals.length) {
      children.push(h2(tr("Counter-signals")));
      for (const c of pv.counterSignals) children.push(bullet(c.point));
    }
    if (pv.implications.length) {
      children.push(h2(tr("So what")));
      for (const t of pv.implications) children.push(bullet(t));
    }
    if (pv.watch.length) {
      children.push(h2(tr("What to watch")));
      for (const t of pv.watch) children.push(bullet(t));
    }
  }

  // Narrazioni
  if (has('narratives') && data.narratives.length) {
    children.push(h1(tr("Narratives")));
    for (const n of data.narratives) {
      children.push(bullet(trf("{0} [{1}{2}] · {3} posts{4}", n.title, sentimentWord(n.stance ?? 'neutral'), n.coordinated ? tr(", coordinated") : '', n.mentionCount, n.description ? ` — ${n.description}` : '')));
    }
  }

  // Timeline
  if (has('timeline') && data.timeline.length) {
    children.push(h1(tr("Sector timeline")));
    for (const e of data.timeline.slice(0, 25)) {
      children.push(bullet(`${new Date(e.eventDate).toLocaleDateString(uiLocale())} — ${e.title}${e.description ? `: ${e.description}` : ''}`));
    }
  }

  // Alert
  if (has('alerts') && data.alerts.length) {
    children.push(h1(tr("Recent alerts")));
    for (const a of data.alerts.slice(0, 8)) {
      const ex = (a.data as { explanation?: string } | null)?.explanation;
      children.push(bullet(`[${new Date(a.createdAt).toLocaleDateString(uiLocale())}] ${a.message}${ex ? ` — ${ex}` : ''}`));
    }
  }

  // Crisis radar & peak
  if (has('crisis') && data.crisis.peak) {
    const pk = data.crisis.peak;
    children.push(h1(trf("Crisis radar — risk {0}/100 ({1})", data.crisis.risk, sentimentWord(data.crisis.level))));
    children.push(p(trf("Risk drivers: {0}", data.crisis.drivers.map((d) => `${d.label} +${d.value}`).join(' · '))));
    children.push(h2(trf("Peak day: {0} — {1} mentions, {2}% negative", pk.day, pk.volume, pk.negShare)));
    if (pk.topics.length) children.push(p(trf("Topics: {0}", pk.topics.map((t) => `${t.topic} (${t.n})`).join(', '))));
    for (const c of pk.content) children.push(bullet(`[${sourceLabel(c.source)}] ${c.title}`));
  }

  // Note finali: informativa art. 50 in forma estesa.
  // ── Persone (personal branding). Erano solo nel PDF: chi le sceglieva e
  // poi esportava in Word non trovava niente, senza che nulla lo avvisasse.
  const ppl = data.people;
  if (has('people') && ppl.ranking.length > 1) {
    children.push(h1(tr("People — the team at a glance")));
    children.push(table(
      [tr("Person"), tr("Audience"), tr("Posts / month"), tr("Avg engagement")],
      ppl.ranking.map((r) => [
        r.name,
        r.followers === null ? '—' : r.followers.toLocaleString(uiLocale()),
        r.perMonth === null ? '—' : String(r.perMonth),
        r.engagement === null ? '—' : String(Math.round(r.engagement)),
      ]),
    ));
    children.push(p(tr("Three different measures: whoever has the largest audience is not necessarily the one engaging it most."), { muted: true, size: 16 }));
  }
  if (has('peopleGrowth') && ppl.cards.some((x) => x.followers)) {
    children.push(h1(tr("Audience growth per person")));
    const rows = ppl.cards.filter((x) => x.followers)
      .sort((a, b) => b.followers!.gained - a.followers!.gained);
    children.push(table([tr("Person"), tr("Gained"), tr("Now")], rows.map((x) => [
      x.name,
      `${x.followers!.gained >= 0 ? '+' : ''}${x.followers!.gained.toLocaleString(uiLocale())}`,
      x.followers!.latest.toLocaleString(uiLocale()),
    ])));
    const span = rows[0]?.followers;
    if (span) children.push(p(trf("Gained between {0} and {1}.", span.from, span.to), { muted: true, size: 16 }));
  }
  if (has('peopleDetail') && ppl.cards.length) {
    children.push(h1(tr("Person cards")));
    for (const c of ppl.cards) {
      if (!c.followers && !c.rhythm && !c.averages.length) continue;
      children.push(h2(c.name));
      const bits: string[] = [];
      if (c.followers) bits.push(trf("{0} followers ({1}{2} since {3})", c.followers.latest.toLocaleString(uiLocale()), c.followers.gained >= 0 ? '+' : '', c.followers.gained.toLocaleString(uiLocale()), c.followers.from));
      if (c.rhythm) bits.push(trf("{0} posts/month over {1} months{2}", c.rhythm.perMonth, c.rhythm.months, c.rhythm.trend !== null ? ` (${c.rhythm.trend >= 0 ? '+' : ''}${c.rhythm.trend}%)` : ''));
      for (const a of c.averages.slice(0, 3)) bits.push(`${a.metric}: ${a.value}`);
      if (bits.length) children.push(p(bits.join('  ·  '), { muted: true, size: 16 }));
      if (c.formats.length) children.push(bullet(trf("Best format: {0} (avg engagement {1} over {2} posts)", c.formats[0].name, c.formats[0].avgEngagement, c.formats[0].posts)));
      if (c.audience.length) {
        const a = c.audience[0];
        children.push(bullet(trf("Audience by {0}: {1}", a.dimension, a.rows.slice(0, 4).map((r) => `${r.name} ${(r.share * 100).toFixed(0)}%`).join(', '))));
      }
    }
  }

  // I grafici costruiti in Studio Graph: una tabella per ciascuno, con il
  // proprio periodo dichiarato — è il suo, non quello del report.
  for (const chart of studio.values()) {
    children.push(h1(chart.title));
    children.push(p(
      trf("{0} per {1}{2} · ultimi {3} giorni", chart.yLabel, chart.xLabel, chart.zLabel ? trf(", diviso per {0}", chart.zLabel) : '', chart.days),
      { muted: true, size: 16 },
    ));
    if (!chart.rows.length) {
      children.push(p(tr("Nessun dato con questi campi nel periodo del grafico."), { muted: true }));
      continue;
    }
    const num = (v: number) => (Number.isInteger(v) ? v.toLocaleString(uiLocale())
      : v.toLocaleString(uiLocale(), { maximumFractionDigits: 2 }));
    const series = [...new Set(chart.rows.map((r) => r.z).filter(Boolean))] as string[];
    if (series.length > 1) {
      const cols = series.slice(0, 6);
      const xs = [...new Set(chart.rows.map((r) => r.x))].slice(0, 40);
      children.push(table([chart.xLabel, ...cols], xs.map((x) => [x, ...cols.map((z) => {
        const v = chart.rows.filter((r) => r.x === x && r.z === z).reduce((a, r) => a + r.y, 0);
        return v ? num(v) : '—';
      })])));
    } else {
      children.push(table([chart.xLabel, chart.yLabel],
        chart.rows.slice(0, 60).map((r) => [r.x, num(r.y)])));
    }
  }

  children.push(new Paragraph({
    spacing: { before: 400, after: 80 },
    children: [new TextRun({ text: tr("NOTE"), bold: true, size: 16, color: '94A3B8' })],
  }));
  children.push(new Paragraph({
    spacing: { after: 100 },
    children: [new TextRun({ text: AI_DISCLOSURE_LONG, size: 15, color: '64748B' })],
  }));

  const doc = new Document({
    creator: 'Radar By Scognamiglio 2026',
    // Marcatura leggibile da una macchina (AI Act art. 50, par. 2).
    subject: AI_DISCLOSURE_META.subject,
    keywords: AI_DISCLOSURE_META.keywords,
    description: AI_DISCLOSURE_META.description,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
    sections: [{
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [new TextRun({ text: AI_DISCLOSURE_SHORT, size: 13, color: '94A3B8' })],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text: trf("Radar By Scognamiglio 2026 — {0} — pag. ", project.name), size: 16, color: '94A3B8' }),
                new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '94A3B8' }),
              ],
            }),
          ],
        }),
      },
      children,
    }],
  });

  const buffer = await Packer.toBuffer(doc);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="social-radar-${slugify(project.name)}-${todayStamp()}.docx"`,
    },
  });
}
