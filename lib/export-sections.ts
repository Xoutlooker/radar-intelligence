import { tr } from '@/lib/tr';
// Unica fonte di verità delle sezioni esportabili: la usano SIA il configuratore
// (client, components/export-bar.tsx) SIA i renderer (server, lib/export-data.ts
// e app/api/export/*). Nessun import: così può stare nel bundle client senza
// trascinarsi dietro il codice server. Aggiungere una sezione qui la rende
// disponibile in tutti e quattro i formati e nel selettore, senza disallineamenti.

export type ExportSection = { id: string; label: string; group: string };

export const EXPORT_SECTIONS = [
  // Overview — il colpo d'occhio del progetto
  { id: 'kpi', label: tr("Summary (KPIs)"), group: 'Overview' },
  { id: 'kpiStandard', label: tr("Standard KPIs (with formulas)"), group: 'Overview' },
  { id: 'reliability', label: tr("Data reliability (critical analysis L1)"), group: 'Overview' },
  { id: 'health', label: tr("Brand Health Index"), group: 'Overview' },
  { id: 'trends', label: tr("Emerging trends"), group: 'Overview' },
  { id: 'volume', label: tr("Volume by source"), group: 'Overview' },
  { id: 'sentiment', label: tr("Sentiment"), group: 'Overview' },
  { id: 'topics', label: tr("Top topics"), group: 'Overview' },
  // Deep analysis — le analisi avanzate
  { id: 'emotions', label: tr("Emotion radar"), group: 'Deep analysis' },
  { id: 'momentum', label: tr("Momentum quadrant"), group: 'Deep analysis' },
  { id: 'flow', label: tr("Conversation flow"), group: 'Deep analysis' },
  { id: 'constellation', label: tr("Semantic constellation"), group: 'Deep analysis' },
  { id: 'geo', label: tr("Countries"), group: 'Deep analysis' },
  { id: 'crisis', label: tr("Crisis radar & peak"), group: 'Deep analysis' },
  // Benchmark & audience — confronti e chi parla
  { id: 'benchmark', label: tr("Benchmark"), group: 'Benchmark & audience' },
  { id: 'sov', label: tr("Share of Voice over time"), group: 'Benchmark & audience' },
  { id: 'audience', label: tr("Audience"), group: 'Benchmark & audience' },
  { id: 'network', label: tr("Influencer network"), group: 'Benchmark & audience' },
  { id: 'pyramid', label: tr("Author pyramid"), group: 'Benchmark & audience' },
  // People — personal branding, quando il progetto segue delle persone
  { id: 'people', label: tr("People leaderboard"), group: 'People' },
  { id: 'peopleGrowth', label: tr("Audience growth per person"), group: 'People' },
  { id: 'peopleDetail', label: tr("Person cards (detail)"), group: 'People' },
  // Intelligence — narrazione e sintesi
  { id: 'pov', label: tr("Point of View"), group: 'Intelligence' },
  { id: 'narratives', label: tr("Narratives"), group: 'Intelligence' },
  { id: 'timeline', label: tr("Event timeline"), group: 'Intelligence' },
  { id: 'alerts', label: tr("Alerts"), group: 'Intelligence' },
  { id: 'brief', label: tr("Daily brief"), group: 'Intelligence' },
  // Raw data — dati grezzi
  { id: 'content', label: tr("Top content"), group: 'Raw data' },
  { id: 'mentions', label: tr("Mentions list"), group: 'Raw data' },
] as const satisfies readonly ExportSection[];

export type SectionId = (typeof EXPORT_SECTIONS)[number]['id'];
export const ALL_SECTION_IDS = EXPORT_SECTIONS.map((s) => s.id) as SectionId[];

/** Ordine dei gruppi per il selettore. */
export const SECTION_GROUPS = [
  'Overview', 'Deep analysis', 'Benchmark & audience', 'People', 'Intelligence', 'Raw data',
] as const;
