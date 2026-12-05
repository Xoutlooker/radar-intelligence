import { tr } from '@/lib/tr';
import type { Connector } from './types';
import { googleNews } from './googlenews';
import { gdelt } from './gdelt';
import { reddit } from './reddit';
import { bluesky } from './bluesky';
import { mastodon } from './mastodon';
import { hackerNews } from './hackernews';
import { youtube } from './youtube';
import { xTwitter } from './x';
import { telegram } from './telegram';
import { rss } from './rss';
import { instagram } from './instagram';
import { facebook } from './facebook';
import { tiktok } from './tiktok';
import { linkedin } from './linkedin';
import { linkedinWeb } from './linkedin-web';
import { newsapi } from './newsapi';
import { stackExchange } from './stackexchange';
import { github } from './github';
import { discord } from './discord';
import { secEdgar } from './sec-edgar';
import { arxiv } from './arxiv';
import { talkwalker } from './talkwalker';
import { lemmy } from './lemmy';
import { newsdata } from './newsdata';
import { podcastIndex } from './podcastindex';

export const CONNECTORS: Connector[] = [
  // Gratuite (alcune richiedono una chiave gratuita: reddit, youtube, discord)
  googleNews, gdelt, reddit, bluesky, mastodon, hackerNews, youtube, telegram, rss, linkedinWeb, stackExchange, github, discord, secEdgar, arxiv,
  lemmy, newsdata, podcastIndex,
  // Premium (si attivano con le chiavi API a pagamento)
  xTwitter, instagram, facebook, tiktok, linkedin, newsapi, talkwalker,
];

/**
 * Articolo di testata o post social?
 *
 * È la distinzione che separa una rassegna stampa dall'ascolto sociale: hanno
 * ritmi, autori e peso diversi, e vanno lette separate. Gli "upload" sono
 * ritagli stampa importati da file, quindi articoli.
 */
export type MentionKind = 'article' | 'post';
export const SOURCE_KIND: Record<string, MentionKind> = {
  googlenews: 'article', gdelt: 'article', newsapi: 'article', rss: 'article', upload: 'article', 'sec-edgar': 'article',
  // Nyomtatott lapok: online kiadásuk (RSS, lib/hu-media.ts) és feltöltött e-lap PDF.
  print: 'article',
  // Podcast-csatornák epizódjai (RSS mellékelt hangfájllal); a szöveg a leírás, majd az átirat.
  podcast: 'article',
  reddit: 'post', bluesky: 'post', mastodon: 'post', hackernews: 'post', youtube: 'post',
  x: 'post', telegram: 'post', instagram: 'post', facebook: 'post', tiktok: 'post',
  linkedin: 'post', linkedin_web: 'post', stackexchange: 'post', github: 'post', discord: 'post',
  arxiv: 'article', talkwalker_news: 'article', talkwalker: 'post',
  lemmy: 'post', newsdata: 'article',
  // Un episodio è prodotto da una redazione, come un articolo: si legge con la
  // rassegna, non con i post.
  podcastindex: 'article',
};
/** Fonte sconosciuta: si presume post, la classe più prudente per il valore media. */
export const kindOf = (source: string): MentionKind => SOURCE_KIND[source] ?? 'post';

/**
 * Categoria tematica di una fonte — non ha effetto sui dati, serve solo a
 * organizzare la pagina Fonti: con 22 connettori un unico elenco piatto per
 * livello (gratis/gratis con chiave/a pagamento) è illeggibile.
 */
export type SourceCategory = 'general' | 'tech' | 'social' | 'video' | 'audio' | 'finance' | 'academic';
export const SOURCE_CATEGORY: Record<string, SourceCategory> = {
  googlenews: 'general', gdelt: 'general', newsapi: 'general', rss: 'general', print: 'general', podcast: 'audio',
  hackernews: 'tech', stackexchange: 'tech', github: 'tech',
  reddit: 'social', bluesky: 'social', mastodon: 'social', x: 'social',
  instagram: 'social', facebook: 'social', tiktok: 'social', telegram: 'social',
  discord: 'social', linkedin: 'social', linkedin_web: 'social',
  youtube: 'video',
  'sec-edgar': 'finance',
  arxiv: 'academic', talkwalker: 'social', talkwalker_news: 'general',
  lemmy: 'social', newsdata: 'general', podcastindex: 'audio',
};
export const CATEGORY_ORDER: SourceCategory[] = ['general', 'finance', 'academic', 'tech', 'social', 'video', 'audio'];
export const CATEGORY_LABEL: Record<SourceCategory, string> = {
  general: tr('General & news'), finance: tr('Financial & corporate'), academic: tr('Academic'),
  tech: tr('Tech & developer'), social: tr('Social & messaging'), video: tr('Video'), audio: tr('Podcasts & audio'),
};

/**
 * Fonti valutate a CPM giornalistico nel valore media. Derivate dalla mappa qui
 * sopra per non avere due classificazioni divergenti — con l'eccezione degli
 * upload, la cui provenienza è ignota: contarli come stampa gonfierebbe il
 * valore di file che potrebbero contenere qualsiasi cosa.
 */
export const NEWS_SOURCES = Object.entries(SOURCE_KIND)
  .filter(([id, k]) => k === 'article' && id !== 'upload')
  .map(([id]) => id);

export const SOURCE_META: Record<string, { label: string; color: string; note?: string }> = {
  googlenews: { label: tr("Google News"), color: '#f59e0b' },
  talkwalker: {
    label: tr("Talkwalker"), color: '#00b8a9',
    note: tr("Mentions pulled live from the corporate Talkwalker (Lumen by Hootsuite) account via its API, inside a project of type \"Talkwalker\": Radar reads the topics already configured there rather than rewriting the query. Each search spends credits from the Talkwalker contract (10 per call plus 1 per result)."),
  },
  talkwalker_news: {
    label: tr("Talkwalker (news)"), color: '#0d9488',
    note: tr("Editorial articles from the Talkwalker index: same acquisition as \"Talkwalker\", read as press coverage rather than social posts."),
  },
  gdelt: { label: tr("GDELT"), color: '#a78bfa' },
  reddit: { label: tr("Reddit"), color: '#ff4500' },
  bluesky: { label: tr("Bluesky"), color: '#38bdf8' },
  mastodon: { label: tr("Mastodon"), color: '#8b5cf6' },
  hackernews: { label: tr("Hacker News"), color: '#f97316' },
  youtube: { label: tr("YouTube"), color: '#ef4444' },
  x: { label: tr("X (Twitter)"), color: '#e2e8f0' },
  telegram: { label: tr("Telegram"), color: '#29b6f6' },
  rss: { label: tr("RSS"), color: '#fbbf24' },
  print: {
    label: tr("Print press"), color: '#d97706',
    note: tr("Newspapers and magazines that also appear in print: their online editions, recognised from the feed address (lib/hu-media.ts), and e-paper PDFs uploaded under Print press. Kept apart from online-only outlets so print coverage can be reported on its own."),
  },
  instagram: { label: tr("Instagram"), color: '#e1306c' },
  facebook: { label: tr("Facebook"), color: '#1877f2' },
  tiktok: { label: tr("TikTok"), color: '#fe2c55' },
  linkedin: {
    label: tr("LinkedIn (page)"), color: '#0a66c2',
    note: tr("Posts from your own company page via the official LinkedIn API: full text, but only your page (needs an approved LinkedIn app and a page admin's token)."),
  },
  linkedin_web: {
    label: tr("LinkedIn (web)"), color: '#4c9ce8',
    note: tr("Public LinkedIn posts and articles by anyone, found through the Tavily search index (official API): partial excerpts, no engagement metrics. A different acquisition model from \"LinkedIn (page)\"."),
  },
  newsapi: { label: tr("NewsAPI"), color: '#14b8a6' },
  stackexchange: {
    label: tr("Stack Exchange"), color: '#f48024',
    note: tr("Questions matching your terms in their title, across Stack Overflow and 5 other Stack Exchange communities (money, workplace, travel, parenting, general computing). Works with no key, at a shared low quota; add a free key to raise it."),
  },
  github: {
    label: tr("GitHub"), color: '#e2e8f0',
    note: tr("Issues and pull requests matching your terms in their title, across all of public GitHub, with the full issue text and its reaction/comment counts. Automated bot-authored issues (changelog trackers, digests) are filtered out. Works with no key, at a low rate limit; add a free token to raise it."),
  },
  discord: {
    label: tr("Discord"), color: '#5865f2',
    note: tr("Messages from the channels of a server you administer, via an official bot (watchlist model, like Facebook) — not search across other people’s servers, which Discord does not offer. Requires a free bot token and the Message Content Intent enabled for it."),
  },
  'sec-edgar': {
    label: tr("SEC EDGAR"), color: '#2c5aa0',
    note: tr("Official SEC filings (8-K material events, 10-K/10-Q reports, DEF 14A proxy statements) by any US-listed company matching your terms — free, no key, US government data. Filing text is not included in the search results, so entries are built from the company, filing type and exhibit description, with a link to the full document."),
  },
  arxiv: {
    label: 'arXiv', color: '#b31b1b',
    note: tr("Academic papers (CS, physics, math, quantitative biology and more) matching your terms, with the full abstract — official free API, no key. Server-side search does light stemming (verified live: \"Claude\" also matched an unrelated astronomy survey named \"CLAUDS\"), so results are re-checked here for a literal match in title or abstract."),
  },
  lemmy: {
    label: tr("Lemmy"), color: '#00bc8c',
    note: tr("Posts and comments from Lemmy, the federated Reddit-like network, read through lemmy.world, which sees the content of the whole federation — free, no key. Server-side search is broad, so every result is re-checked here for a literal match in title or text."),
  },
  newsdata: {
    label: tr("NewsData.io"), color: '#6366f1',
    note: tr("News from 100,000+ outlets in 80+ languages. Free key, 200 credits a day, commercial use allowed. One search per project per collection (10 articles, a 100-character boolean query); the remaining terms rotate on the next run. Full text is not in the free plan: articles are enriched afterwards like the others."),
  },
  podcast: {
    label: tr("Podcasts"), color: '#e11d48',
    note: tr("Episodes of the podcast feeds in your RSS list (any feed whose items carry an audio file). The episode description is matched at once; when speech-to-text is configured (STT_*), the audio is transcribed and every place your terms are said out loud is found, with its timestamp."),
  },
  podcastindex: {
    label: tr("Podcast Index"), color: '#f43f5e',
    note: tr("Podcast episodes whose title or description mentions your terms, from the open Podcast Index directory (non-profit, free key and secret). The description is read, not the audio: an episode that only names the topic out loud is not found."),
  },
  upload: {
    label: tr("Imported file"), color: '#94a3b8',
    note: tr("Rows imported from your Excel/CSV files: content, authors and dates are exactly what the file contains — nothing is collected from the web."),
  },
};
