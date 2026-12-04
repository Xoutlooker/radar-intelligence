import { tr, trf, uiLang } from '@/lib/tr';
import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { getCurrentProject } from '@/lib/data';
import { collectExportData, parseExportOptions, parseStudioIds, slugify, sourceLabel, todayStamp, sentimentWord } from '@/lib/export-data';
import { resolveStudioBlocks } from '@/lib/studio';
import { AI_DISCLOSURE_LONG, AI_DISCLOSURE_META, AI_DISCLOSURE_SHORT } from '@/lib/ai-disclosure';
import { competitiveTitle, findingGrid, overallLabel, periodLine, verdictGroups, verdictLabel } from '@/lib/kpi-export';
import type { KpiUnit } from '@/lib/kpi-standard';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const HEADER_STYLE: Partial<ExcelJS.Style> = {
  font: { bold: true, color: { argb: 'FFFFFFFF' } },
  fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16203C' } },
};

/**
 * Munkalapnév az Excel szabályai szerint: legfeljebb 31 karakter, a : \ / ? * [ ]
 * jelek nélkül, és egyedi. A fordítás (pl. magyar) hosszabb lehet az eredetinél.
 */
function sheetName(wb: ExcelJS.Workbook, name: string): string {
  const base = name.replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
  const taken = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
  let out = base;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  return out;
}

function sheet(wb: ExcelJS.Workbook, name: string, columns: { header: string; key: string; width?: number }[]) {
  const ws = wb.addWorksheet(sheetName(wb, name));
  ws.columns = columns.map((c) => ({ ...c, width: c.width ?? 18 }));
  ws.getRow(1).eachCell((cell) => Object.assign(cell, { style: HEADER_STYLE }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  // Piè di pagina di stampa: l'informativa segue il foglio anche quando viene
  // stampato o convertito in PDF, dove il foglio "Note" non arriva.
  ws.headerFooter = { oddFooter: `&L&7${AI_DISCLOSURE_SHORT}&R&7&P / &N` };
  return ws;
}

/** Formato numerico di Excel per unità: il valore resta un numero ricalcolabile. */
const NUM_FMT: Record<KpiUnit, string> = {
  count: '#,##0', pct: '0.0"%"', points: '0.0', ratio: '0.00', index: '"×"0.0', perDay: '0.0',
};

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

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Radar By Scognamiglio 2026';
  wb.created = new Date();
  // Marcatura leggibile da una macchina (AI Act art. 50, par. 2).
  wb.subject = AI_DISCLOSURE_META.subject;
  wb.keywords = AI_DISCLOSURE_META.keywords;
  wb.description = AI_DISCLOSURE_META.description;

  // 1. Mention
  if (has('mentions')) {
  const wsM = sheet(wb, tr("Mentions"), [
    { header: tr("Date"), key: 'data', width: 17 },
    { header: tr("Source"), key: 'fonte', width: 13 },
    { header: tr("Title"), key: 'titolo', width: 45 },
    { header: tr("Text"), key: 'testo', width: 60 },
    { header: tr("Author"), key: 'autore', width: 20 },
    { header: tr("Community"), key: 'community', width: 20 },
    { header: tr("Language"), key: 'lingua', width: 8 },
    { header: tr("Sentiment"), key: 'sentiment', width: 11 },
    { header: tr("Score"), key: 'score', width: 8 },
    { header: tr("Like"), key: 'like', width: 8 },
    { header: tr("Comments"), key: 'commenti', width: 10 },
    { header: tr("Shares"), key: 'condivisioni', width: 12 },
    { header: tr("Engagement"), key: 'engagement', width: 12 },
    { header: tr("Topics"), key: 'temi', width: 30 },
    { header: 'URL', key: 'url', width: 45 },
  ]);
  for (const m of data.allMentions) {
    wsM.addRow({
      data: m.publishedAt, fonte: sourceLabel(m.source), titolo: m.title ?? '',
      testo: m.content.slice(0, 500), autore: m.authorHandle ?? m.author ?? '',
      community: m.community ?? '', lingua: m.language ?? '',
      sentiment: sentimentWord(m.sentiment ?? 'awaiting'), score: m.sentimentScore,
      like: m.engagement?.likes, commenti: m.engagement?.comments,
      condivisioni: m.engagement?.shares, engagement: Math.round(m.engagementScore),
      temi: (m.topics ?? []).join(', '), url: m.url ?? '',
    });
  }
  }

  // 2. Volume giornaliero per fonte
  if (has('volume')) {
  const wsV = sheet(wb, tr("Daily volume"), [
    { header: tr("Day"), key: 'g', width: 12 },
    { header: tr("Source"), key: 'f', width: 15 },
    { header: tr("Mentions"), key: 'n', width: 10 },
  ]);
  for (const r of data.dashboard.volumeByDay) {
    wsV.addRow({ g: r.day, f: sourceLabel(r.source), n: Number(r.n) });
  }
  }

  // 3. Sentiment
  if (has('sentiment')) {
  const wsS = sheet(wb, tr("Sentiment"), [
    { header: tr("Sentiment"), key: 's', width: 14 },
    { header: tr("Mentions (7 days)"), key: 'n', width: 18 },
  ]);
  for (const r of data.dashboard.sentimentDist) wsS.addRow({ s: sentimentWord(r.sentiment), n: r.n });
  }

  // 3·kpi. KPI standard — numeri veri, non testo: chi apre il file deve poter
  // rifare i conti, e una cella "1.234,5" scritta come testo non si somma.
  if (has('kpiStandard') && data.standard.raw.cur.n > 0) {
    const k = data.standard;
    const it = k.lang === 'it';
    const verdicts = new Map(data.reliability.verdicts.map((v) => [v.id, v]));
    const wsK = sheet(wb, tr("Standard KPIs"), [
      { header: 'KPI', key: 'k', width: 34 },
      { header: it ? 'Valore' : tr("Value"), key: 'v', width: 14 },
      { header: it ? 'Periodo prec.' : tr("Previous"), key: 'p', width: 14 },
      { header: 'Δ', key: 'd', width: 12 },
      { header: it ? 'Δ% (Δ in punti per le percentuali)' : tr("Δ% (Δ in points for percentages)"), key: 'dp', width: 16 },
      { header: it ? 'Tipo' : tr("Type"), key: 't', width: 12 },
      { header: it ? 'Base (menzioni)' : tr("Base (mentions)"), key: 'b', width: 14 },
      { header: it ? 'Affidabilità' : tr("Reliability"), key: 'r', width: 40 },
      { header: tr("Formula"), key: 'f', width: 60 },
      { header: it ? 'Note' : tr("Notes"), key: 'n', width: 60 },
    ]);
    for (const x of k.kpis) {
      const v = verdicts.get(x.id);
      const row = wsK.addRow({
        k: x.label,
        v: x.value ?? (it ? 'n.d.' : 'n/a'),
        p: x.previous ?? (it ? 'n.d.' : 'n/a'),
        d: x.delta ?? '',
        dp: x.deltaPct === null ? '' : x.deltaPct / 100,
        t: x.kind === 'absolute' ? (it ? 'assoluto' : tr('absolute')) : (it ? 'calcolato' : tr('calculated')),
        b: x.base,
        r: v ? verdictLabel(v.verdict, k.lang) + (v.verdict !== 'reliable' ? ` — ${v.reason}` : '') : '',
        f: x.formula ?? '', n: x.note ?? '',
      });
      for (const key of ['v', 'p', 'd'] as const) row.getCell(key).numFmt = NUM_FMT[x.unit];
      row.getCell('dp').numFmt = '0.0%';
    }
    wsK.addRow({});
    wsK.addRow({ k: periodLine(k) });
    for (const n of k.notes) wsK.addRow({ k: n });

    if (k.channels.length) {
      const wsCh = sheet(wb, tr("KPIs by channel"), [
        { header: it ? 'Canale' : tr("Channel"), key: 'c', width: 18 },
        { header: it ? 'Menzioni' : tr("Mentions"), key: 'm', width: 11 },
        { header: it ? 'Menzioni periodo prec.' : tr("Previous mentions"), key: 'pm', width: 14 },
        { header: it ? '% sul totale' : tr("% of total"), key: 's', width: 11 },
        { header: it ? 'Reach potenziale' : tr("Potential reach"), key: 'r', width: 14 },
        { header: tr("Engagement"), key: 'e', width: 12 },
        { header: it ? 'Eng. medio' : tr("Avg eng."), key: 'em', width: 11 },
        { header: tr("ER reach %"), key: 'er', width: 11 },
        { header: 'NSS', key: 'nss', width: 8 },
        { header: it ? 'Δ% menzioni' : tr("Δ% mentions"), key: 'dm', width: 12 },
      ]);
      for (const c of k.channels) {
        const row = wsCh.addRow({
          c: sourceLabel(c.source) + (c.previousMentions === 0 && !k.previousIncomplete ? (it ? ' (nuova)' : tr(' (new)')) : ''),
          m: c.mentions, pm: c.previousMentions,
          s: c.share === null ? '' : c.share / 100,
          r: c.reach ?? 'n.d.', e: c.engagement ?? 'n.d.', em: c.engPerMention ?? 'n.d.',
          er: c.erReach === null ? 'n.d.' : c.erReach / 100,
          nss: c.nss ?? 'n.d.',
          dm: c.deltaMentionsPct === null ? '' : c.deltaMentionsPct / 100,
        });
        row.getCell('s').numFmt = '0.0%';
        row.getCell('er').numFmt = '0.00%';
        row.getCell('dm').numFmt = '0.0%';
        row.getCell('em').numFmt = '0.00';
        row.getCell('nss').numFmt = '0.0';
      }
    }

    if (k.competitive.length) {
      const wsCo = sheet(wb, tr("Competitive KPIs"), [
        { header: it ? 'Entità' : tr("Entity"), key: 'n', width: 22 },
        { header: it ? 'Il tuo brand' : tr("Your brand"), key: 'b', width: 11 },
        { header: it ? 'Menzioni' : tr("Mentions"), key: 'm', width: 11 },
        { header: 'SOV', key: 'sov', width: 9 },
        { header: it ? 'Δ SOV (punti)' : tr("Δ SOV (points)"), key: 'd', width: 13 },
        { header: tr("Engagement"), key: 'e', width: 12 },
        { header: 'SOE', key: 'soe', width: 9 },
        { header: it ? 'Positive' : tr("Positive"), key: 'pos', width: 9 },
        { header: tr("Share of Positive Voice"), key: 'spv', width: 20 },
        { header: 'NSS', key: 'nss', width: 8 },
      ]);
      for (const c of k.competitive) {
        const row = wsCo.addRow({
          n: c.name, b: c.isOwnBrand ? (it ? 'sì' : tr('yes')) : '',
          m: c.mentions,
          sov: c.sov === null ? '' : c.sov / 100,
          d: k.previousIncomplete || c.sovDeltaPoints === null ? '' : c.sovDeltaPoints,
          e: c.engagement,
          soe: c.soe === null ? '' : c.soe / 100,
          pos: c.positive,
          spv: c.spv === null ? '' : c.spv / 100,
          nss: c.nss ?? 'n.d.',
        });
        for (const key of ['sov', 'soe', 'spv'] as const) row.getCell(key).numFmt = '0.0%';
        row.getCell('d').numFmt = '+0.0;-0.0;0.0';
        row.getCell('nss').numFmt = '0.0';
      }
      wsCo.addRow({});
      wsCo.addRow({ n: competitiveTitle(k.lang) });
    }
  }

  // 3·affidabilità. L'analisi critica L1 — rilievi, cosa non dire, verdetti.
  if (has('reliability') && data.standard.raw.cur.n > 0) {
    const r = data.reliability;
    const lang = data.standard.lang;
    const it = lang === 'it';
    const g = findingGrid(r, lang);
    const wsR = sheet(wb, tr("Data reliability"), g.headers.map((h, i) => ({ header: h, key: `c${i}`, width: [40, 50, 50, 12, 45][i] })));
    for (const row of g.rows) {
      const added = wsR.addRow(Object.fromEntries(row.map((v, i) => [`c${i}`, v])));
      added.alignment = { wrapText: true, vertical: 'top' };
    }
    wsR.addRow({});
    wsR.addRow({ c0: `${overallLabel(r, lang)} — ${r.overallReason}` }).font = { bold: true };
    if (r.cannotSay.length) {
      wsR.addRow({});
      wsR.addRow({ c0: it ? 'Cosa non si può scrivere nel report' : tr("What the report cannot say") }).font = { bold: true };
      for (const c of r.cannotSay) wsR.addRow({ c0: c });
    }
    for (const grp of verdictGroups(r, lang)) {
      wsR.addRow({});
      wsR.addRow({ c0: grp.title }).font = { bold: true };
      for (const item of grp.items) wsR.addRow({ c0: item });
    }
  }

  // 3a. Health Index (market + brand + confronto)
  if (has('health') && data.health.theme.total > 0) {
  const wsH = sheet(wb, tr("Health Index"), [
    { header: tr("Scope"), key: 'sc', width: 20 },
    { header: tr("Metric"), key: 'm', width: 20 },
    { header: tr("Value (0-100)"), key: 'v', width: 14 },
    { header: tr("Weight"), key: 'w', width: 10 },
  ]);
  wsH.addRow({ sc: tr("Market"), m: trf("OVERALL — {0}", sentimentWord(data.health.theme.grade)), v: data.health.theme.score, w: '100%' });
  for (const c of data.health.theme.components) wsH.addRow({ sc: tr("Market"), m: c.label, v: c.value, w: `${Math.round(c.weight * 100)}%` });
  if (data.health.brand) {
    wsH.addRow({ sc: trf("Brand: {0}", data.health.brand.name), m: trf("OVERALL — {0}", sentimentWord(data.health.brand.health.grade)), v: data.health.brand.health.score, w: '100%' });
    for (const c of data.health.brand.health.components) wsH.addRow({ sc: trf("Brand: {0}", data.health.brand.name), m: c.label, v: c.value, w: `${Math.round(c.weight * 100)}%` });
  }
  if (data.health.compare.length > 1) {
    const wsC = sheet(wb, tr("Health ranking"), [
      { header: tr("Entity"), key: 'e', width: 26 },
      { header: tr("Health score"), key: 's', width: 14 },
      { header: tr("Mentions"), key: 'n', width: 10 },
      { header: tr("Your brand"), key: 'b', width: 12 },
    ]);
    for (const c of data.health.compare) wsC.addRow({ e: c.name, s: c.score, n: c.total, b: c.isBrand ? tr('yes') : '' });
  }
  }

  // 3b. Emotion radar
  if (has('emotions') && data.emotions.length) {
  const wsE = sheet(wb, tr("Emotion radar"), [
    { header: tr("Emotion"), key: 'e', width: 14 },
    { header: tr("Mentions"), key: 'n', width: 10 },
    { header: tr("Share %"), key: 'sh', width: 10 },
  ]);
  for (const e of data.emotions) wsE.addRow({ e: sentimentWord(e.emotion), n: e.value, sh: e.share });
  }

  // 4. Temi
  if (has('topics')) {
  const wsT = sheet(wb, tr("Topics"), [
    { header: tr("Topic"), key: 't', width: 30 },
    { header: tr("Mentions"), key: 'n', width: 10 },
  ]);
  for (const r of data.dashboard.topTopics) wsT.addRow({ t: r.topic, n: Number(r.n) });
  }

  // 4·pyramid. Author influence pyramid
  if (has('pyramid') && data.pyramid.tiers.length) {
  const wsPy = sheet(wb, tr("Author pyramid"), [
    { header: tr("Tier"), key: 't', width: 16 },
    { header: tr("Authors"), key: 'a', width: 10 },
    { header: tr("Reach"), key: 'r', width: 12 },
    { header: tr("Share of reach %"), key: 's', width: 16 },
    { header: tr("Examples"), key: 'e', width: 40 },
  ]);
  for (const t of data.pyramid.tiers) {
    wsPy.addRow({ t: t.label, a: t.authors, r: Math.round(t.reach), s: t.sharePct, e: t.examples.join(', ') });
  }
  }

  // 4·network. Influencer network (top autori per community)
  if (has('network') && data.network.nodes.length) {
  const wsNet = sheet(wb, tr("Influencer network"), [
    { header: tr("Author"), key: 'a', width: 24 },
    { header: tr("Focus topic"), key: 'c', width: 22 },
    { header: tr("Source"), key: 'f', width: 14 },
    { header: tr("Posts"), key: 'p', width: 8 },
    { header: tr("Engagement"), key: 'e', width: 12 },
  ]);
  for (const n of [...data.network.nodes].sort((a, b) => b.engagement - a.engagement)) {
    wsNet.addRow({ a: n.label, c: n.community, f: sourceLabel(n.source), p: n.posts, e: n.engagement });
  }
  }

  // 4·flow. Conversation flow (Source → Topic → Sentiment)
  if (has('flow') && data.flow.links.length) {
  const lbl = new Map(data.flow.nodes.map((n) => [n.key, n.label]));
  const wsF = sheet(wb, tr("Conversation flow"), [
    { header: tr("From"), key: 'a', width: 24 },
    { header: tr("To"), key: 'b', width: 24 },
    { header: tr("Mentions"), key: 'n', width: 10 },
  ]);
  for (const l of [...data.flow.links].sort((a, b) => b.value - a.value)) {
    wsF.addRow({ a: lbl.get(l.source) ?? l.source, b: lbl.get(l.target) ?? l.target, n: l.value });
  }
  }

  // 4·constellation. Semantic constellation (termini + co-occorrenze)
  if (has('constellation') && data.constellation.nodes.length) {
  const wsN = sheet(wb, tr("Key terms"), [
    { header: tr("Term"), key: 't', width: 26 },
    { header: tr("Frequency"), key: 'f', width: 12 },
    { header: tr("Avg sentiment"), key: 's', width: 16 },
  ]);
  for (const n of data.constellation.nodes) wsN.addRow({ t: n.term, f: n.freq, s: n.sentiment });
  if (data.constellation.edges.length) {
    const wsE = sheet(wb, tr("Term co-occurrence"), [
      { header: tr("Term A"), key: 'a', width: 24 },
      { header: tr("Term B"), key: 'b', width: 24 },
      { header: tr("Together (n)"), key: 'w', width: 12 },
    ]);
    for (const e of data.constellation.edges) wsE.addRow({ a: e.a, b: e.b, w: e.weight });
  }
  }

  // 4a. Momentum quadrant
  if (has('momentum') && data.momentum.length) {
  const wsQ = sheet(wb, tr("Momentum quadrant"), [
    { header: tr("Topic"), key: 't', width: 26 },
    { header: tr("Volume"), key: 'v', width: 10 },
    { header: tr("Acceleration %"), key: 'a', width: 15 },
    { header: tr("Quadrant"), key: 'q', width: 16 },
    { header: tr("Avg sentiment"), key: 's', width: 16 },
  ]);
  for (const p of data.momentum) wsQ.addRow({ t: p.topic, v: p.volume, a: p.acceleration, q: sentimentWord(p.quadrant), s: p.sentiment });
  }

  // 4b. Geographic map (per lingua/area)
  if (has('geo') && data.geo.length) {
  const wsG = sheet(wb, tr("Geographic map"), [
    { header: tr("Area / language"), key: 'c', width: 24 },
    { header: tr("Lang"), key: 'l', width: 8 },
    { header: tr("Mentions"), key: 'n', width: 10 },
    { header: tr("Share %"), key: 'sh', width: 10 },
    { header: tr("Avg sentiment"), key: 's', width: 16 },
  ]);
  for (const g of data.geo) {
    wsG.addRow({ c: g.country, l: g.lang, n: g.volume, sh: g.share, s: g.sentiment });
  }
  }

  // 4c. Share of Voice over time (giorno × entità)
  if (has('sov') && data.sov.entities.length) {
  const wsSov = sheet(wb, tr("Share of Voice"), [
    { header: tr("Day"), key: 'day', width: 12 },
    ...data.sov.entities.map((e) => ({ header: e, key: e, width: 16 })),
  ]);
  for (const row of data.sov.days) {
    const r: Record<string, string | number> = { day: String(row.day) };
    for (const e of data.sov.entities) r[e] = Number(row[e] ?? 0);
    wsSov.addRow(r);
  }
  }

  // 5. Benchmark
  if (has('benchmark')) {
  const total = data.benchmark.reduce((s, r) => s + r.total, 0);
  const wsB = sheet(wb, tr("Benchmark"), [
    { header: tr("Entity"), key: 'e', width: 20 },
    { header: tr("Keyword"), key: 'k', width: 35 },
    { header: tr("Mentions (14 days)"), key: 'n', width: 18 },
    { header: tr("Share of voice %"), key: 'sov', width: 16 },
    { header: tr("Avg sentiment"), key: 's', width: 16 },
  ]);
  for (const r of data.benchmark) {
    wsB.addRow({
      e: r.entity.name, k: r.entity.keywords.join(', '), n: r.total,
      sov: total ? Number(((r.total / total) * 100).toFixed(1)) : null,
      s: r.avgSentiment === null ? null : Number(r.avgSentiment.toFixed(2)),
    });
  }
  }

  // 6. Audience
  if (has('audience')) {
  const wsC = sheet(wb, tr("Community"), [
    { header: tr("Community"), key: 'c', width: 28 },
    { header: tr("Source"), key: 'f', width: 15 },
    { header: tr("Mentions"), key: 'n', width: 10 },
    { header: tr("Avg sentiment"), key: 's', width: 16 },
  ]);
  for (const r of data.audience.communities) {
    wsC.addRow({
      c: r.community, f: sourceLabel(r.source), n: r.n,
      s: r.avgSentiment === null ? null : Number(r.avgSentiment.toFixed(2)),
    });
  }
  const wsA = sheet(wb, tr("Authors"), [
    { header: tr("Author"), key: 'a', width: 25 },
    { header: tr("Handle"), key: 'h', width: 22 },
    { header: tr("Source"), key: 'f', width: 15 },
    { header: tr("Post"), key: 'n', width: 8 },
    { header: tr("Total engagement"), key: 'e', width: 18 },
  ]);
  for (const r of data.audience.authors) {
    wsA.addRow({ a: r.author, h: r.authorHandle ?? '', f: sourceLabel(r.source), n: r.n, e: Math.round(r.engagement) });
  }
  }

  // 6b. Trend / Narrazioni / Timeline
  if (has('trends') && data.trends.length) {
    const ws = sheet(wb, tr("Trend"), [
      { header: tr("Topic"), key: 't', width: 26 }, { header: tr("Score (×norm)"), key: 's', width: 14 },
      { header: tr("Mentions 24h"), key: 'n', width: 12 }, { header: tr("Explanation"), key: 'e', width: 70 },
    ]);
    for (const t of data.trends) ws.addRow({ t: t.topic, s: Number(t.score.toFixed(1)), n: t.n24, e: t.explanation ?? '' });
  }
  if (has('pov') && data.pov.pov) {
    const pv = data.pov.pov;
    const ws = sheet(wb, tr("Point of View"), [
      { header: tr("Block"), key: 'i', width: 7 }, { header: tr("Kind"), key: 'k', width: 13 },
      { header: tr("Title"), key: 't', width: 45 }, { header: tr("Confidence"), key: 'c', width: 12 },
      { header: tr("Figures"), key: 'f', width: 45 }, { header: tr("Narrative"), key: 'b', width: 90 },
    ]);
    ws.addRow({ i: '', k: tr("THESIS"), t: pv.headline, c: '', f: '', b: '' });
    for (const par of pv.intro ?? []) ws.addRow({ k: tr('intro'), b: par.text });
    for (const [i, b] of pv.blocks.entries()) {
      ws.addRow({
        i: i + 1, k: b.kind, t: b.title, c: b.confidence,
        f: b.stats.map((s) => `${s.value} — ${s.label}`).join(' · '), b: b.body,
      });
    }
    for (const c of pv.counterSignals) ws.addRow({ k: tr('counter-signal'), b: c.point });
    for (const t of pv.implications) ws.addRow({ k: tr('implication'), b: t });
    for (const t of pv.watch) ws.addRow({ k: tr('watch'), b: t });
  }

  if (has('narratives') && data.narratives.length) {
    const ws = sheet(wb, tr("Narratives"), [
      { header: tr("Title"), key: 't', width: 40 }, { header: tr("Stance"), key: 's', width: 14 },
      { header: tr("Coordinated"), key: 'c', width: 12 }, { header: tr("Post"), key: 'n', width: 8 },
      { header: tr("Description"), key: 'd', width: 70 },
    ]);
    for (const n of data.narratives) ws.addRow({ t: n.title, s: sentimentWord(n.stance), c: n.coordinated ? tr('yes') : tr('no'), n: n.mentionCount, d: n.description ?? '' });
  }
  if (has('timeline') && data.timeline.length) {
    const ws = sheet(wb, tr("Timeline"), [
      { header: tr("Date"), key: 'd', width: 12 }, { header: tr("Event"), key: 't', width: 45 },
      { header: tr("Importance"), key: 'i', width: 12 }, { header: tr("Description"), key: 'de', width: 70 },
    ]);
    for (const e of data.timeline) ws.addRow({ d: e.eventDate, t: e.title, i: e.importance, de: e.description ?? '' });
  }

  // 7. Content ratings
  if (has('content')) {
  const wsR = sheet(wb, tr("Content ratings"), [
    { header: tr("Title/Text"), key: 't', width: 55 },
    { header: tr("Source"), key: 'f', width: 13 },
    { header: tr("Engagement"), key: 'e', width: 12 },
    { header: tr("Percentile"), key: 'p', width: 11 },
    { header: tr("AI score"), key: 'q', width: 9 },
    { header: tr("Relevance"), key: 'rel', width: 10 },
    { header: tr("Virality"), key: 'vir', width: 9 },
    { header: tr("Risk"), key: 'risk', width: 9 },
    { header: tr("AI note"), key: 'nota', width: 45 },
    { header: 'URL', key: 'u', width: 45 },
  ]);
  for (const r of data.ratings) {
    wsR.addRow({
      t: r.title || r.content.slice(0, 120), f: sourceLabel(r.source),
      e: Math.round(r.engagementScore), p: r.percentile,
      q: r.quality?.score, rel: r.quality?.relevance, vir: r.quality?.virality,
      risk: r.quality?.risk, nota: r.quality?.note ?? '', u: r.url ?? '',
    });
  }
  }

  // 7b. Crisis radar & peak
  if (has('crisis') && data.crisis.peak) {
  const wsCr = sheet(wb, tr("Crisis radar"), [
    { header: tr("Metric"), key: 'm', width: 26 },
    { header: tr("Value"), key: 'v', width: 40 },
  ]);
  wsCr.addRow({ m: tr("Risk index (0-100)"), v: `${data.crisis.risk} — ${sentimentWord(data.crisis.level)}` });
  for (const d of data.crisis.drivers) wsCr.addRow({ m: d.label, v: `+${d.value}` });
  wsCr.addRow({ m: tr("Peak day"), v: data.crisis.peak.day });
  wsCr.addRow({ m: tr("Peak volume"), v: data.crisis.peak.volume });
  wsCr.addRow({ m: tr("Peak negative %"), v: `${data.crisis.peak.negShare}%` });
  wsCr.addRow({ m: tr("Peak topics"), v: data.crisis.peak.topics.map((t) => `${t.topic} (${t.n})`).join(', ') });
  for (const c of data.crisis.peak.content) wsCr.addRow({ m: trf("Content [{0}]", sourceLabel(c.source)), v: c.title });
  }

  // 8. Alert e Brief
  if (has('alerts')) {
  const wsAl = sheet(wb, tr("Alert"), [
    { header: tr("Date"), key: 'd', width: 17 },
    { header: tr("Type"), key: 't', width: 18 },
    { header: tr("Severity"), key: 's', width: 10 },
    { header: tr("Message"), key: 'm', width: 70 },
    { header: tr("Explanation"), key: 'e', width: 70 },
  ]);
  for (const a of data.alerts) wsAl.addRow({
    d: a.createdAt, t: a.type, s: a.severity, m: a.message,
    e: (a.data as { explanation?: string } | null)?.explanation ?? '',
  });
  }

  if (has('brief')) {
  const wsBr = sheet(wb, tr("Brief"), [
    { header: tr("Date"), key: 'd', width: 12 },
    { header: tr("Brief"), key: 'b', width: 120 },
  ]);
  for (const b of data.briefs) {
    const row = wsBr.addRow({ d: b.briefDate, b: b.content });
    row.getCell('b').alignment = { wrapText: true, vertical: 'top' };
  }
  }

  // ── Persone (personal branding): un foglio per la classifica e uno per le
  // schede. Mancavano del tutto: sceglierle e non trovarle era peggio che non
  // poterle scegliere.
  const ppl = data.people;
  if (has('people') && ppl.ranking.length > 1) {
    const ws = sheet(wb, tr("People"), [
      { header: tr("Person"), key: 'name', width: 30 },
      { header: tr("Audience"), key: 'followers', width: 14 },
      { header: tr("Posts / month"), key: 'perMonth', width: 14 },
      { header: tr("Avg engagement"), key: 'engagement', width: 16 },
    ]);
    for (const r of ppl.ranking) {
      ws.addRow({
        name: r.name,
        followers: r.followers ?? '',
        perMonth: r.perMonth ?? '',
        engagement: r.engagement === null ? '' : Math.round(r.engagement),
      });
    }
  }
  if ((has('peopleGrowth') || has('peopleDetail')) && ppl.cards.length) {
    const ws = sheet(wb, tr("Person cards"), [
      { header: tr("Person"), key: 'name', width: 30 },
      { header: tr("Followers now"), key: 'latest', width: 15 },
      { header: tr("Gained"), key: 'gained', width: 12 },
      { header: tr("From"), key: 'from', width: 12 },
      { header: tr("To"), key: 'to', width: 12 },
      { header: tr("Posts / month"), key: 'perMonth', width: 14 },
      { header: tr("Trend %"), key: 'trend', width: 10 },
      { header: tr("Best format"), key: 'format', width: 26 },
      { header: tr("Audience split"), key: 'audience', width: 46 },
    ]);
    for (const c of ppl.cards) {
      const a = c.audience[0];
      ws.addRow({
        name: c.name,
        latest: c.followers?.latest ?? '',
        gained: c.followers?.gained ?? '',
        from: c.followers?.from ?? '',
        to: c.followers?.to ?? '',
        perMonth: c.rhythm?.perMonth ?? '',
        trend: c.rhythm?.trend ?? '',
        format: c.formats[0] ? `${c.formats[0].name} (${c.formats[0].avgEngagement})` : '',
        audience: a ? `${a.dimension}: ${a.rows.slice(0, 4).map((r) => `${r.name} ${(r.share * 100).toFixed(0)}%`).join(', ')}` : '',
      });
    }
  }

  // Un foglio per ogni grafico di Studio Graph, in forma lunga: chi apre un
  // Excel vuole i dati per rifarci sopra una pivot, non un'immagine.
  const usedNames = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
  for (const [id, chart] of studio) {
    // I nomi dei fogli Excel non ammettono : \\ / ? * [ ] e si fermano a 31 caratteri.
    const base = (chart.title.replace(/[:\\/?*[\]]/g, ' ').trim() || trf("Grafico {0}", id)).slice(0, 28);
    let name = base;
    for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
    usedNames.add(name.toLowerCase());

    const ws = sheet(wb, name, [
      { header: chart.xLabel || 'X', key: 'x', width: 34 },
      ...(chart.zLabel ? [{ header: chart.zLabel, key: 'z', width: 24 }] : []),
      { header: chart.yLabel || tr("Valore"), key: 'y', width: 18 },
    ]);
    for (const r of chart.rows) ws.addRow({ x: r.x, z: r.z ?? '', y: r.y });
    // Il periodo del grafico è suo, non del report: va scritto dove sta il dato.
    const note = ws.addRow([trf("Periodo del grafico: ultimi {0} giorni · generato il {1}", chart.days, new Date().toLocaleDateString(uiLang() === 'hu' ? 'hu-HU' : 'it-IT'))]);
    note.font = { color: { argb: 'FF64748B' }, size: 9 };
  }

  // Se nessun foglio è stato aggiunto, evita un file corrotto
  if (wb.worksheets.length === 0) sheet(wb, tr("Empty"), [{ header: tr("No section selected"), key: 'x', width: 40 }]);

  // Foglio "Note": l'informativa estesa, sempre presente e sempre l'ultima.
  const wsNote = wb.addWorksheet(sheetName(wb, tr("Note")));
  wsNote.getColumn(1).width = 120;
  const noteTitle = wsNote.addRow([tr("NOTE")]);
  noteTitle.font = { bold: true, color: { argb: 'FF64748B' } };
  const noteBody = wsNote.addRow([AI_DISCLOSURE_LONG]);
  noteBody.height = 72;
  noteBody.getCell(1).alignment = { wrapText: true, vertical: 'top' };
  noteBody.getCell(1).font = { color: { argb: 'FF64748B' } };
  wsNote.headerFooter = { oddFooter: `&L&7${AI_DISCLOSURE_SHORT}` };

  const buffer = await wb.xlsx.writeBuffer();
  return new NextResponse(buffer as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="radar-${slugify(project.name)}-${todayStamp()}.xlsx"`,
    },
  });
}
