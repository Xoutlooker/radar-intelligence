// LinkedIn: Tavily-keresőkifejezés, havi keret, dátum, hibaüzenetek; LinkedIn-oldal API-verzió.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  linkedinSearchTerms, linkedinQuery, tavilyBody, tavilyError, parseTitle, resultToMention, linkedinWeb, takeTavilyQuotaHit,
} from '../lib/connectors/linkedin-web';
import { linkedinError, LINKEDIN_API_VERSION } from '../lib/connectors/linkedin';
import { quotaMonth, linkedinProjectFilter } from '../lib/tavily-quota';
import { searchAllowance } from '../lib/youtube-quota';
import { setConnectorConfig } from '../lib/connector-config';

const q = (anyTerms: string[], extra: Record<string, unknown> = {}) => ({
  anyTerms, allTerms: [], excludeTerms: [] as string[], languages: ['hu'], countries: ['HU'], ...extra,
});

test('a keresőkifejezés a fő kifejezésekből áll, a rövidítés kimarad', () => {
  assert.deepEqual(linkedinSearchTerms(['NKE', 'Deli Gergely', 'Ludovika']), ['Deli Gergely', 'Ludovika']);
  assert.equal(linkedinQuery({ anyTerms: ['Kis Norbert', 'Norbert Kis'], excludeTerms: [] }), '"Kis Norbert" OR "Norbert Kis"');
  assert.equal(linkedinQuery({ anyTerms: ['Speck Gyula'], excludeTerms: ['foci'] }), '"Speck Gyula" -foci');
  assert.equal(linkedinQuery({ anyTerms: ['NKE'], excludeTerms: [] }), '');
});

test('a feltétel-csoport (pl. NKE-kapcsolat) nem kerül a keresésbe, azt a központi szűrő alkalmazza', () => {
  const b = tavilyBody(q(['Kis Norbert'], { groups: [['NKE', 'Ludovika', 'egyetemi tanár']] }));
  assert.equal(b.query, '"Kis Norbert"');
  assert.deepEqual(b.include_domains, ['linkedin.com']);
  assert.equal(b.include_published_date, true);
  assert.equal(b.search_depth, 'basic');
  assert.equal(b.country, 'hungary');
  assert.equal(tavilyBody(q(['Kis Norbert'], { countries: [] })).country, undefined);
});

test('a Tavily hibakódjaiból érthető üzenet; a 432/433 kerethiba', () => {
  assert.equal(tavilyError(432, '{"detail":{"error":"limit"}}').quota, true);
  assert.equal(tavilyError(433, '').quota, true);
  assert.equal(tavilyError(401, '').quota, false);
  assert.match(tavilyError(500, '{"detail":"boom"}').message, /500 boom/);
});

test('a találatból említés lesz a Tavily dátumával; nem LinkedIn-cím kimarad', () => {
  const now = new Date('2026-12-05T08:00:00Z');
  const m = resultToMention({ url: 'https://www.linkedin.com/posts/x-123', title: 'Kiss Péter on LinkedIn: Konferencia az NKE-n', content: 'Szöveg', published_date: '2026-12-03T10:00:00Z' }, now);
  assert.ok(m);
  assert.equal(m.author, 'Kiss Péter');
  assert.equal(m.title, 'Konferencia az NKE-n');
  assert.equal(m.publishedAt.toISOString(), '2026-12-03T10:00:00.000Z');
  assert.equal(m.authorHandle, undefined);
  assert.equal(resultToMention({ url: 'https://example.com/x', title: 't', content: 'c' }, now), null);
  assert.equal(resultToMention({ url: 'https://www.linkedin.com/pulse/x', title: 't', content: 'c', published_date: null }, now)?.publishedAt, now);
  assert.equal(resultToMention({ url: 'https://www.linkedin.com/pulse/x', title: 't', content: 'c' }, now)?.community, 'article');
  assert.deepEqual(parseTitle('Valami | LinkedIn'), { title: 'Valami' });
});

test('a havi keret egyenletesen oszlik el a hónapban (körönként legfeljebb 1)', () => {
  // 900 kereset, 2 projekt, 30 napos hónap, 15 perces körök: a hónap végére sem lépjük túl.
  let total = 0; const used = [0, 0];
  const cycles = 30 * 96;
  for (let c = 0; c < cycles; c++) {
    for (let p = 0; p < 2; p++) {
      const n = searchAllowance({ daily: 900, projects: 2, usedTotal: total, usedProject: used[p], fraction: c / cycles, perRun: 1 });
      used[p] += n; total += n;
    }
  }
  assert.ok(total <= 900 && total >= 890, String(total));
  // A hónap közepén projektenként kb. a fele része használható el.
  assert.equal(searchAllowance({ daily: 900, projects: 2, usedTotal: 0, usedProject: 226, fraction: 0.5, perRun: 1 }), 0);
  assert.equal(searchAllowance({ daily: 900, projects: 2, usedTotal: 0, usedProject: 200, fraction: 0.5, perRun: 1 }), 1);
});

test('a keret hónapja és eltelt része', () => {
  const m = quotaMonth(new Date('2026-12-16T12:00:00Z'));
  assert.equal(m.month, '2026-12');
  assert.ok(Math.abs(m.fraction - 0.5) < 0.01, String(m.fraction));
  assert.deepEqual([...linkedinProjectFilter('3,5')!], [3, 5]);
  assert.equal(linkedinProjectFilter(''), null);
});

test('LinkedIn-oldal: friss API-verzió és érthető hibák', () => {
  assert.match(LINKEDIN_API_VERSION, /^\d{6}$/);
  assert.ok(Number(LINKEDIN_API_VERSION) >= 202512, LINKEDIN_API_VERSION);
  assert.match(linkedinError(401, ''), /token/i);
  assert.match(linkedinError(426, ''), new RegExp(LINKEDIN_API_VERSION));
  assert.match(linkedinError(400, '{"message":"Requested version 20240901 is not active"}'), /LINKEDIN_API_VERSION/);
});

test('Tavily-hívás: helyes kérés, kerethiba jelzése', async () => {
  const realFetch = globalThis.fetch;
  let sent: Record<string, unknown> = {};
  let status = 200;
  globalThis.fetch = (async (_u: string | URL, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    if (status !== 200) return new Response('{"detail":{"error":"limit"}}', { status });
    return new Response(JSON.stringify({ results: [
      { url: 'https://www.linkedin.com/posts/a', title: 'Deli Gergely on LinkedIn: x', content: 'Deli Gergely rektor', published_date: '2026-12-04' },
      { url: 'https://example.com/b', title: 'nem LinkedIn', content: 'x' },
    ] }), { status: 200 });
  }) as typeof fetch;
  try {
    setConnectorConfig({ TAVILY_API_KEY: 'k' });
    const out = await linkedinWeb.fetchMentions(q(['Deli Gergely', 'Gergely Deli']));
    assert.equal(sent.query, '"Deli Gergely" OR "Gergely Deli"');
    assert.deepEqual(out.map((m) => m.externalId), ['https://www.linkedin.com/posts/a']);
    assert.equal(takeTavilyQuotaHit(), false);
    status = 432;
    await assert.rejects(linkedinWeb.fetchMentions(q(['Deli Gergely'])), /Tavily/);
    assert.equal(takeTavilyQuotaHit(), true);
    // Kereshető kifejezés nélkül nincs hívás.
    sent = {};
    assert.deepEqual(await linkedinWeb.fetchMentions(q(['NKE'])), []);
    assert.deepEqual(sent, {});
  } finally {
    globalThis.fetch = realFetch;
    setConnectorConfig({});
  }
});

test('LinkedIn-oldal: 30 percig egyetlen lekérés minden projektnek, helyi szűrés a kifejezésekre', async () => {
  const { linkedin, postMatches } = await import('../lib/connectors/linkedin');
  assert.ok(postMatches('Deli Gergely rektor beszéde', ['deli gergely']));
  assert.ok(!postMatches('Nyílt nap', ['Deli Gergely']));
  assert.ok(postMatches('bármi', []));
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ elements: [
      { id: 'urn:li:share:1', commentary: 'Deli Gergely rektor köszöntötte a hallgatókat', publishedAt: Date.parse('2026-12-04T10:00:00Z') },
      { id: 'urn:li:share:2', commentary: 'Nyílt nap az NKE-n', publishedAt: Date.parse('2026-12-03T10:00:00Z') },
    ] }), { status: 200 });
  }) as typeof fetch;
  try {
    setConnectorConfig({ LINKEDIN_ACCESS_TOKEN: 'tok-12345678', LINKEDIN_ORG_ID: 'urn:li:organization:42' });
    const a = await linkedin.fetchMentions(q(['Deli Gergely']));
    const b = await linkedin.fetchMentions(q(['nyílt nap']));
    assert.deepEqual(a.map((m) => m.externalId), ['urn:li:share:1']);
    assert.deepEqual(b.map((m) => m.externalId), ['urn:li:share:2']);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = realFetch;
    setConnectorConfig({});
  }
});
