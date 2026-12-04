// YouTube: keresőkifejezés, csatornalista, napi keret elosztása, hibaüzenetek.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  youtubeSearchQuery, youtubeSearchParams, parseChannelList, videoContent, videoToMention,
  matchesAny, youtubeErrorMessage, youtube,
} from '../lib/connectors/youtube';
import { searchAllowance, quotaDay, youtubeProjectFilter } from '../lib/youtube-quota';
import { setConnectorConfig } from '../lib/connector-config';

const q = (anyTerms: string[], extra: Record<string, unknown> = {}) => ({
  anyTerms, allTerms: [], excludeTerms: [] as string[], languages: ['hu'], countries: ['HU'], ...extra,
});

test('egy keresés több kifejezést lefed a YouTube VAGY-operátorával', () => {
  assert.equal(youtubeSearchQuery({ anyTerms: ['Nemzeti Közszolgálati Egyetem', 'Ludovika'], excludeTerms: ['foci'] }),
    '"Nemzeti Közszolgálati Egyetem"|Ludovika -foci');
  // Legfeljebb öt kifejezés, a | és az idézőjel nem törheti el a kifejezést.
  const many = youtubeSearchQuery({ anyTerms: ['a|b', 'c"d', 'egyes', 'kettes', 'hármas', 'négyes'], excludeTerms: [] });
  assert.equal(many, '"a b"|"c d"|egyes|kettes|hármas');
  assert.equal(youtubeSearchQuery({ anyTerms: [], excludeTerms: [] }), '');
});

test('a keresés magyar országra és nyelvre szűr, és csak friss videókat kér', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const p = youtubeSearchParams(q(['NKE']), now);
  assert.equal(p.regionCode, 'HU');
  assert.equal(p.relevanceLanguage, 'hu');
  assert.equal(p.order, 'date');
  assert.equal(p.maxResults, '50');
  assert.equal(p.publishedAfter, '2026-12-01T12:00:00Z');
  const none = youtubeSearchParams({ ...q(['x']), languages: [], countries: [] }, now);
  assert.equal(none.regionCode, undefined);
  assert.equal(none.relevanceLanguage, undefined);
});

test('a csatornalista elfogadja a @nevet, a linket és az UC-azonosítót', () => {
  const list = parseChannelList(`@telex, https://www.youtube.com/@PartizanMedia
    https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv  # megjegyzés @nemkell
    UCabcdefghijklmnopqrstuv; @TELEX ; nem-csatorna`);
  assert.deepEqual(list, [
    { handle: 'telex' }, { handle: 'PartizanMedia' }, { id: 'UCabcdefghijklmnopqrstuv' },
  ]);
  assert.deepEqual(parseChannelList(undefined), []);
  assert.deepEqual(parseChannelList('@hírtv'), [{ handle: 'hírtv' }]);
});

test('a videó szövege a találat körüli leírásrész és a címkék', () => {
  const long = `${'bevezető szöveg '.repeat(100)}Itt beszél a Nemzeti Közszolgálati Egyetem kutatója. ${'zárás '.repeat(50)}`;
  const c = videoContent({ title: 'Cím', description: long, tags: ['NKE', 'biztonságpolitika'] }, ['közszolgálati']);
  assert.ok(c.includes('Közszolgálati Egyetem'), c.slice(0, 200));
  assert.ok(c.endsWith('[NKE, biztonságpolitika]'));
  assert.equal(videoContent({ title: 'Csak cím', description: '', tags: [] }, []), 'Csak cím');
});

test('a videóból említés lesz nézettséggel és nyelvvel', () => {
  const m = videoToMention({
    id: 'abc123', statistics: { viewCount: '1500', likeCount: '20', commentCount: '3' },
    snippet: { title: 'Interjú', description: 'Leírás', channelTitle: 'Telex', channelId: 'UCx', publishedAt: '2026-12-04T08:00:00Z', defaultAudioLanguage: 'hu-HU' },
  }, []);
  assert.ok(m);
  assert.equal(m.url, 'https://www.youtube.com/watch?v=abc123');
  assert.equal(m.language, 'hu');
  assert.equal(m.reach, 1500);
  assert.equal(m.author, 'Telex');
  assert.equal(m.authorHandle, undefined);
  assert.deepEqual(m.engagement, { likes: 20, comments: 3, views: 1500 });
  assert.equal(videoToMention({ id: 'x' }, []), null);
});

test('a csatornák videóit a projekt kulcsszavaira szűrjük (szó eleje, ékezet nélkül)', () => {
  assert.ok(matchesAny({ title: 'Az NKE-n tartott konferencia', content: '' }, ['NKE']));
  assert.ok(matchesAny({ title: 'x', content: 'Kozszolgalati' }, ['közszolgálati']));
  assert.ok(!matchesAny({ title: 'BANKEGYESÜLET', content: '' }, ['nke']));
  assert.ok(!matchesAny({ title: 'bármi', content: '' }, []));
});

test('a napi keresési keret egyenletesen oszlik el a nap és a projektek között', () => {
  const base = { daily: 90, projects: 2, usedTotal: 0, usedProject: 0 };
  // A nap elején is van egy keresés.
  assert.equal(searchAllowance({ ...base, fraction: 0 }), 1);
  // Délben a projekt fele része (22,5) használható el – egy körben legfeljebb 2.
  assert.equal(searchAllowance({ ...base, fraction: 0.5, usedProject: 22 }), 1);
  assert.equal(searchAllowance({ ...base, fraction: 0.5, usedProject: 23 }), 0);
  assert.equal(searchAllowance({ ...base, fraction: 0.5 }), 2);
  // A nap végén sem lépi túl a projekt a részét, a példány a napi keretet.
  assert.equal(searchAllowance({ ...base, fraction: 1, usedProject: 45 }), 0);
  assert.equal(searchAllowance({ ...base, fraction: 1, usedProject: 10, usedTotal: 90 }), 0);
  // Kerethiba után aznap nincs több keresés.
  assert.equal(searchAllowance({ ...base, fraction: 0.9, exhausted: true }), 0);
  assert.equal(searchAllowance({ ...base, daily: 0, fraction: 0.9 }), 0);
});

test('15 perces gyűjtésnél egy nap alatt sem lépjük túl a keretet', () => {
  for (const projects of [1, 2, 5]) {
    let total = 0;
    const used = Array.from({ length: projects }, () => 0);
    for (let cycle = 0; cycle < 96; cycle++) {
      for (let p = 0; p < projects; p++) {
        const n = searchAllowance({ daily: 90, projects, usedTotal: total, usedProject: used[p], fraction: cycle / 96 });
        used[p] += n; total += n;
      }
    }
    assert.ok(total <= 90, `${projects} projekt: ${total}`);
    assert.ok(total >= 85, `${projects} projekt: csak ${total} keresés`);
  }
});

test('a keret napja csendes-óceáni idő szerint vált (magyar idő szerint reggel 9-kor)', () => {
  assert.equal(quotaDay(new Date('2026-12-04T07:59:00Z')).day, '2026-12-03');
  assert.equal(quotaDay(new Date('2026-12-04T08:01:00Z')).day, '2026-12-04');
  const f = quotaDay(new Date('2026-12-04T20:00:00Z')).fraction; // PT 12:00
  assert.ok(Math.abs(f - 0.5) < 0.001, String(f));
});

test('YOUTUBE_PROJECTS: csak a megadott projektek', () => {
  assert.equal(youtubeProjectFilter(''), null);
  assert.deepEqual([...youtubeProjectFilter('3, 5;x')!], [3, 5]);
});

test('a Google hibaválaszából érthető üzenet lesz', () => {
  const body = (reason: string, message = '') => ({ error: { code: 403, message, errors: [{ reason }] } });
  assert.equal(youtubeErrorMessage(403, body('quotaExceeded')).reason, 'quotaExceeded');
  assert.equal(youtubeErrorMessage(403, body('accessNotConfigured')).reason, 'accessNotConfigured');
  assert.equal(youtubeErrorMessage(400, body('badRequest', 'API key not valid. Please pass a valid API key.')).reason, 'keyInvalid');
  assert.match(youtubeErrorMessage(500, null).message, /500/);
});

test('keresés nélkül, csatorna nélkül nincs hívás; kerethibánál a csatornák eredménye megmarad', async () => {
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.pathname.split('/').pop()!);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    switch (url.pathname.split('/').pop()) {
      case 'search': return json(403, { error: { code: 403, message: 'quota', errors: [{ reason: 'quotaExceeded' }] } });
      case 'channels': return json(200, { items: [{ id: 'UC0123456789012345678901' }] });
      case 'playlistItems': return json(200, { items: [{ contentDetails: { videoId: 'v1', videoPublishedAt: new Date().toISOString() } }, { contentDetails: { videoId: 'v2', videoPublishedAt: new Date().toISOString() } }] });
      case 'videos': return json(200, { items: [
        { id: 'v1', snippet: { title: 'Az NKE rektora a Telexnek', description: '', channelTitle: 'Telex', publishedAt: new Date().toISOString() } },
        { id: 'v2', snippet: { title: 'Időjárás', description: '', channelTitle: 'Telex', publishedAt: new Date().toISOString() } },
      ] });
      default: return json(404, {});
    }
  }) as typeof fetch;
  try {
    setConnectorConfig({ YOUTUBE_API_KEY: 'k' });
    assert.deepEqual(await youtube.fetchMentions(q(['NKE'])), []);
    assert.equal(calls.length, 0);

    setConnectorConfig({ YOUTUBE_API_KEY: 'k', YOUTUBE_CHANNELS: '@telex' });
    const out = await youtube.fetchMentions(q(['NKE', 'Ludovika'], { youtubeSearch: true }));
    assert.deepEqual(out.map((m) => m.externalId), ['v1']);
    assert.ok(calls.includes('search') && calls.includes('playlistItems'));
    const { takeYoutubeQuotaHit } = await import('../lib/connectors/youtube');
    assert.equal(takeYoutubeQuotaHit(), true);
    assert.equal(takeYoutubeQuotaHit(), false);

    // Csak keresés, és az is kerethibát kap: ezt jelezni kell.
    setConnectorConfig({ YOUTUBE_API_KEY: 'k' });
    await assert.rejects(youtube.fetchMentions(q(['Ludovika'], { youtubeSearch: true })), /keret|quota/i);
  } finally {
    globalThis.fetch = realFetch;
    setConnectorConfig({});
  }
});

test('8b: a legfeljebb 3 betűs rövidítés kimarad a YouTube-keresésből', async () => {
  const { youtubeSearchTerms } = await import('../lib/connectors/youtube');
  assert.deepEqual(youtubeSearchTerms(['NKE', 'Ludovika', 'Nemzeti Közszolgálati Egyetem', 'MI', 'a b']),
    ['Ludovika', 'Nemzeti Közszolgálati Egyetem', 'a b']);
  assert.equal(youtubeSearchQuery({ anyTerms: ['NKE', 'Ludovika'], excludeTerms: [] }), 'Ludovika');
  assert.equal(youtubeSearchQuery({ anyTerms: ['NKE'], excludeTerms: [] }), '');
});

test('8b: magyar projektben csak a magyar videók maradnak (valós zajos példák)', async () => {
  const { languageAllowed, looksHungarian } = await import('../lib/connectors/youtube');
  const hu = ['hu'];
  const v = (title: string, content = '', language?: string) => ({ title, content, language });
  // Zaj, amit a „NKE” keresés hozott:
  assert.equal(languageAllowed(v('Ike bu nke anyi 👹💪🏾'), hu), false);
  assert.equal(languageAllowed(v('CHINEKE NKE ELUIGWE 🙏 | Powerful Live Igbo Gospel Praise', 'Experience the power of praise'), hu), false);
  assert.equal(languageAllowed(v('Guceceka Si Intege Nke;Ni imbaraga zo kwifata'), hu), false);
  assert.equal(languageAllowed(v('$NKE long #shorts', 'NKE may look like it has found a bottom', 'en'), hu), false);
  assert.equal(languageAllowed(v('Gaon....bihar #villagelife #viral #nke'), hu), false);
  assert.equal(languageAllowed(v('Experiencia única en la ciudad', 'Más información aquí'), hu), false);
  // Ami maradjon:
  assert.equal(languageAllowed(v('NKE Hírek 2026.12.04.', 'Ünnepélyes keretek között került megrendezésre szerda délután az Egyetemi címek'), hu), true);
  assert.equal(languageAllowed(v('Bármi', '', 'hu'), hu), true);
  assert.equal(languageAllowed(v('Interjú a Ludovika kutatójával', 'Beszélgetés a biztonságpolitikáról'), hu), true);
  // Ha a megadott nyelv rossz, de a szöveg egyértelműen magyar, marad.
  assert.equal(languageAllowed(v('Mit jelent ez Magyarország számára?', 'A szakértő szerint nem lesz könnyű', 'en'), hu), true);
  // Más nyelvű projektnél nyelv nélküli videó marad, más megadott nyelvű nem.
  assert.equal(languageAllowed(v('Anything'), ['en']), true);
  assert.equal(languageAllowed(v('Algo', '', 'es'), ['en']), false);
  assert.equal(languageAllowed(v('Algo'), []), true);
  assert.ok(looksHungarian('Ünnepélyes gála az egyetemen'));
  assert.ok(!looksHungarian('Über die Brücke'));
});

test('8b: a nem magyar csatornavideó és keresési találat kimarad', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL) => {
    const name = new URL(String(input)).pathname.split('/').pop();
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const now = new Date().toISOString();
    if (name === 'search') return json({ items: [{ id: { videoId: 's1' } }, { id: { videoId: 's2' } }] });
    if (name === 'videos') return json({ items: [
      { id: 's1', snippet: { title: 'Ike bu nke anyi', description: '', channelTitle: 'IKEM', publishedAt: now } },
      { id: 's2', snippet: { title: 'Ludovika: interjú a rektorral', description: 'Beszélgetés az egyetem jövőjéről', channelTitle: 'Hír TV', publishedAt: now, defaultAudioLanguage: 'hu' } },
    ] });
    return json({});
  }) as typeof fetch;
  try {
    setConnectorConfig({ YOUTUBE_API_KEY: 'k' });
    const out = await youtube.fetchMentions(q(['NKE', 'Ludovika'], { youtubeSearch: true }));
    assert.deepEqual(out.map((m) => m.externalId), ['s2']);
  } finally {
    globalThis.fetch = realFetch;
    setConnectorConfig({});
  }
});
