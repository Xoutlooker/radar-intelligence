// ---------------------------------------------------------------------------
// Conservazione delle menzioni raccolte.
//
// Il default resta 90 giorni (piano gratuito Neon). Un'istanza con un proprio
// Postgres — tipicamente un archivio stampa, dove lo storico conta — può
// alzarlo con RADAR_RETENTION_DAYS. Mai sotto 7 giorni: sotto, i confronti
// settimanali non avrebbero un periodo precedente.
// ---------------------------------------------------------------------------

const parsed = Number(process.env.RADAR_RETENTION_DAYS);

export const RETENTION_DAYS = Number.isFinite(parsed) && parsed > 0 ? Math.max(7, Math.round(parsed)) : 90;

// A YouTube API szabályzata (Developer Policies III.E.4) szerint az API-ból
// kapott adat (cím, csatornanév, leírás, statisztika) legfeljebb 30 napig
// tárolható frissítés nélkül. A Radar nem frissíti a régi videókat, ezért a
// YouTube-említések alapból 30 nap után törlődnek. YOUTUBE_RETENTION_DAYS-szel
// állítható; az általános megőrzési időnél tovább nem tart.
const ytParsed = Number(process.env.YOUTUBE_RETENTION_DAYS);
export const YOUTUBE_RETENTION_DAYS = Math.min(RETENTION_DAYS,
  Number.isFinite(ytParsed) && ytParsed > 0 ? Math.round(ytParsed) : 30);
