import { ExternalLink } from 'lucide-react';
import { getCurrentProject } from '@/lib/data';
import { getCurrentUser, isAdmin } from '@/lib/auth';
import { getLocale } from '@/lib/i18n';
import { getConnectorCredStatuses } from '@/lib/connector-credentials';
import { podcastData, showName } from '@/lib/podcasts';
import { fmtNumber, type Lang } from '@/lib/kpi-standard';
import { PageHeader, EmptyState } from '@/components/ui';
import { SectionTabs } from '@/components/section-tabs';
import { ConnectorKeys } from '@/components/connector-keys';
import { Bars, Section, Tile } from '@/components/facts-ui';
import { transcriptionStatus } from '@/lib/podcast-transcribe';

export const metadata = { title: 'Podcasts' };

export default async function PodcastPage() {
  const locale = await getLocale();
  // A számformázás olasz/angol; a szövegek magyarul is megvannak.
  const lang: Lang = locale === 'it' ? 'it' : 'en';
  const L = (it: string, en: string, hu?: string) => (locale === 'hu' && hu ? hu : locale === 'it' ? it : en);
  const project = await getCurrentProject();
  if (!project) return <EmptyState message={L('Nessun progetto selezionato.', 'No project selected.', 'Nincs kiválasztott projekt.')} />;
  const [d, user, creds, stt] = await Promise.all([
    podcastData(project.id), getCurrentUser(), getConnectorCredStatuses(), transcriptionStatus(project.rssFeeds ?? []),
  ]);
  const admin = isAdmin(user);
  const feedEpisodes = stt.done + stt.pending + stt.errors + stt.skipped;
  const enabled = (creds.podcastindex?.configured ?? false) || feedEpisodes > 0;
  const date = (x: Date) => x.toLocaleDateString(locale === 'hu' ? 'hu-HU' : lang === 'it' ? 'it-IT' : 'en-GB', { day: '2-digit', month: 'short' });

  return (
    <>
      <SectionTabs group="facts" lang={lang} />
      <PageHeader
        title="Podcast"
        subtitle={L(
          'Le trasmissioni che parlano del tema, e quelle che ci tornano ogni settimana.',
          'Shows that talk about the topic, and those that keep coming back to it.',
          'A műsorok, amelyek a témáról beszélnek, és azok, amelyek hétről hétre visszatérnek rá.')}
        info={L(
          'Due fonti. Podcast Index, la directory aperta dei podcast: si leggono titolo e descrizione. I feed podcast nella lista RSS del progetto: se la trascrizione (STT_*) è configurata, si ascolta anche l’audio e si trovano i punti in cui il tema viene nominato, con il minuto. Uno show è “ricorrente” se ha almeno tre episodi sul tema distribuiti su più di due settimane.',
          'Two sources. Podcast Index, the open podcast directory: titles and descriptions are read. The podcast feeds in the project’s RSS list: with speech-to-text configured (STT_*), the audio is transcribed too, and every place the topic is said out loud is found, with its timestamp. A show is “recurring” with at least three episodes on the topic spread over more than two weeks.',
          'Két forrás. A Podcast Index nyílt podcastkatalógusából a cím és a leírás alapján. A projekt RSS-listájában lévő podcast-csatornákból: ha be van állítva a beszédfelismerés (STT_*), a Radar meg is hallgatja az adást, és megkeresi, hol hangzik el a téma, időbélyeggel. Egy műsor „visszatérő”, ha legalább három epizódja szól a témáról, több mint két hét alatt.')}
      />

      {feedEpisodes > 0 && (
        <Section className="mb-4" title={L('Trascrizione', 'Transcription', 'Átirat')}>
          {stt.enabled ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Tile label={L(`Trascritti (${stt.days} giorni)`, `Transcribed (${stt.days} days)`, `Átírt epizód (${stt.days} nap)`)} value={fmtNumber(stt.done, lang)}
                  hint={`${fmtNumber(stt.minutesDone, lang)} ${L('minuti', 'minutes', 'perc')}`} />
                <Tile label={L('In coda', 'Queued', 'Sorban áll')} value={fmtNumber(stt.pending, lang)} />
                <Tile label={L('Oggi', 'Today', 'Ma felhasználva')} value={`${fmtNumber(stt.usedToday, lang)} / ${fmtNumber(stt.dailyBudget, lang)}`}
                  hint={L('minuti / tetto giornaliero', 'minutes / daily cap', 'perc / napi keret')} />
                <Tile label={L('Errori', 'Errors', 'Hiba')} value={fmtNumber(stt.errors, lang)}
                  hint={stt.skipped ? `${stt.skipped} ${L('saltati (troppo lunghi)', 'skipped (too long)', 'kihagyva (túl hosszú)')}` : undefined} />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">{stt.provider} · {stt.model}</p>
              {stt.recentErrors.length > 0 && (
                <ul className="mt-2 text-[11px] text-red-300/80">
                  {stt.recentErrors.map((e, i) => <li key={i}>{e.show} – {e.title}: {e.error}</li>)}
                </ul>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">
              {L(
                `${feedEpisodes} episodi dai feed podcast del progetto, ma la trascrizione non è configurata: si legge solo la descrizione. Per ascoltare l’audio imposta STT_API_KEY (OpenAI o Groq) o STT_BASE_URL (server proprio) — vedi docs/hu/README.md.`,
                `${feedEpisodes} episodes from the project’s podcast feeds, but speech-to-text is not configured: only descriptions are read. To transcribe the audio set STT_API_KEY (OpenAI or Groq) or STT_BASE_URL (your own server) — see docs/hu/README.md.`,
                `${feedEpisodes} epizód a projekt podcast-csatornáiból, de a beszédfelismerés nincs beállítva, ezért csak a leírásukat olvassuk. Az adások meghallgatásához állítsd be az STT_API_KEY (OpenAI vagy Groq) vagy az STT_BASE_URL (saját szerver) értékét — lásd docs/hu/README.md.`)}
            </p>
          )}
        </Section>
      )}

      {admin && creds.podcastindex && (
        <div className="mb-4 inline-block rounded-lg border border-[var(--border)] px-4 py-2">
          <ConnectorKeys connectorId="podcastindex" fields={creds.podcastindex.fields} />
        </div>
      )}

      {!enabled && d.episodes === 0 && (
        <EmptyState message={L(
          'Due modi: aggiungi i feed RSS dei podcast alla lista RSS del progetto (Progetti), oppure inserisci qui sopra chiave e segreto gratuiti di Podcast Index (api.podcastindex.org). Gli episodi arrivano alla prossima raccolta.',
          'Two ways: add podcast RSS feeds to the project’s RSS list (Projects), or save a free Podcast Index key and secret above (api.podcastindex.org). Episodes arrive with the next collection.',
          'Két lehetőség: vedd fel a podcastok RSS-csatornáit a projekt RSS-listájába (Projektek; ajánlott lista: docs/hu/podcast-forrasok.txt), vagy add meg fent a Podcast Index ingyenes kulcsát és titkát (api.podcastindex.org). Az epizódok a következő gyűjtéssel érkeznek.')} />
      )}
      {enabled && d.episodes === 0 && (
        <EmptyState message={L(
          'Nessun episodio sul tema negli ultimi 90 giorni. Se la chiave o i feed sono appena stati aggiunti, premi “Aggiorna ora”: gli episodi arrivano con la raccolta.',
          'No episodes on the topic in the last 90 days. If the key or the feeds were just added, press “Refresh now”: episodes arrive with the collection.',
          'Az elmúlt 90 napban nincs a témáról szóló epizód. Ha most adtad meg a kulcsot vagy a csatornákat, nyomd meg a „Frissítés most” gombot: az epizódok a gyűjtéssel érkeznek.')} />
      )}

      {d.episodes > 0 && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label={L('Episodi (90 giorni)', 'Episodes (90 days)', 'Epizód (90 nap)')} value={fmtNumber(d.episodes, lang)} />
            <Tile label={L('Trasmissioni', 'Shows', 'Műsor')} value={fmtNumber(d.shows.length, lang)} />
            <Tile label={L('Trasmissioni ricorrenti', 'Recurring shows', 'Visszatérő műsor')} value={fmtNumber(d.recurring, lang)}
              hint={L('tornano sul tema', 'keep coming back to the topic', 'újra és újra előveszik a témát')} />
            <Tile label={L('Ore di ascolto', 'Hours of audio', 'Hanganyag (óra)')} value={fmtNumber(d.hours, lang)}
              hint={L('durata degli episodi che la dichiarano', 'duration of episodes that declare it', 'a hosszukat megadó epizódokból')} />
          </div>

          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <Section className="lg:col-span-2 overflow-x-auto" title={L('Le trasmissioni', 'The shows', 'A műsorok')}>
              <table className="w-full min-w-[32rem] text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Show</th>
                    <th className="px-2 py-2 text-right font-semibold">{L('Episodi', 'Episodes', 'Epizód')}</th>
                    <th className="px-2 py-2 text-right font-semibold">{L('Minuti', 'Minutes', 'Perc')}</th>
                    <th className="px-2 py-2 font-semibold">{L('Lingua', 'Language', 'Nyelv')}</th>
                    <th className="px-2 py-2 font-semibold">{L('Ultimo', 'Latest', 'Legutóbbi')}</th>
                  </tr>
                </thead>
                <tbody>
                  {d.shows.map((s) => (
                    <tr key={s.name} className="border-b border-[var(--border)]/60 last:border-0">
                      <td className="py-1.5 pr-3 text-slate-200">
                        {s.name}
                        {s.recurring && <span className="ml-1.5 rounded bg-sky-500/15 px-1 py-0.5 text-[9px] text-sky-300">{L('ricorrente', 'recurring', 'visszatérő')}</span>}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{fmtNumber(s.episodes, lang)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{s.minutes ? fmtNumber(s.minutes, lang) : '—'}</td>
                      <td className="px-2 py-1.5 uppercase text-slate-400">{s.languages.join(', ') || '—'}</td>
                      <td className="px-2 py-1.5 text-slate-400">{date(s.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
            <Section title={L('Lingue', 'Languages', 'Nyelvek')}>
              <Bars lang={lang} items={d.languages.map((l) => ({ label: l.language.toUpperCase(), value: l.n }))} />
            </Section>
          </div>

          <Section title={L('Episodi più recenti', 'Latest episodes', 'Legfrissebb epizódok')}>
            <ul className="flex flex-col divide-y divide-[var(--border)]">
              {d.latest.map((e) => (
                <li key={e.id} className="py-2 text-xs first:pt-0 last:pb-0">
                  <a href={e.url ?? '#'} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 text-slate-200 hover:text-sky-300">
                    {e.title} <ExternalLink className="mt-0.5 size-3 shrink-0" />
                  </a>
                  <p className="text-[11px] text-slate-500">{showName(e.community)} · {date(e.publishedAt)}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{e.content}</p>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </>
  );
}
