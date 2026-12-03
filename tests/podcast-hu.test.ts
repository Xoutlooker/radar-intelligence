import { test } from 'node:test';
import assert from 'node:assert/strict';
import { episodeKey, formatTimestamp, parseDuration, showCommunity } from '../lib/podcast-feed';
import { findHits } from '../lib/podcast-transcribe';
import { projectFilter } from '../lib/project-filter';
import { showName, episodeMinutes } from '../lib/podcasts';
import type { projects } from '../lib/db/schema';

type Project = typeof projects.$inferSelect;
const project = (p: Partial<Project>) => ({ keywords: [], allTerms: [], excludeTerms: [], queryPlan: null, ...p }) as unknown as Project;

test('itunes:duration: másodperc, pp:mm, óó:pp:mm', () => {
  assert.equal(parseDuration('3725'), 3725);
  assert.equal(parseDuration('62:05'), 3725);
  assert.equal(parseDuration('1:02:05'), 3725);
  assert.equal(parseDuration(''), undefined);
  assert.equal(parseDuration('egy óra'), undefined);
});

test('időbélyeg és műsornév a podcastoldal formájában', () => {
  assert.equal(formatTimestamp(754), '12:34');
  assert.equal(formatTimestamp(3725), '1:02:05');
  assert.equal(formatTimestamp(5), '0:05');
  const c = showCommunity('Partizán', 3725);
  assert.equal(c, 'Partizán · 62 min');
  assert.equal(showName(c), 'Partizán');
  assert.equal(episodeMinutes(c), 62);
});

test('epizódazonosító: stabil, csatornánként különböző', () => {
  const a = episodeKey('https://x/feed', 'guid-1');
  assert.equal(a, episodeKey('https://x/feed', 'guid-1'));
  assert.notEqual(a, episodeKey('https://y/feed', 'guid-1'));
  assert.match(a, /^pod:[0-9a-f]{16}$/);
});

const seg = (s: number, t: string) => ({ s, e: s + 10, t });

test('átirat: találat időbélyeggel és környezettel; kizáró szó csak a környezetben számít', () => {
  const segments = [
    seg(0, 'Jó estét, ez a heti gazdasági műsor.'),
    seg(10, 'Molnár Áron is velünk van a stúdióban.'),
    seg(600, 'Beszéljünk az energiaárakról.'),
    seg(610, 'A MOL-nál ma bejelentették, hogy új üzemet építenek.'),
    seg(620, 'Ez sok munkahelyet jelent a régióban.'),
    seg(1800, 'Végül a Richter Gedeon negyedéves számairól.'),
  ];
  const hits = findHits(segments, projectFilter(project({ keywords: ['MOL', 'Richter Gedeon'], excludeTerms: ['Molnár'] })));
  assert.equal(hits.length, 2);
  assert.equal(hits[0].at, 610);
  assert.match(hits[0].text, /energiaárakról.*MOL-nál.*munkahelyet/);
  assert.equal(hits[0].term, 'MOL');
  assert.equal(hits[1].at, 1800);
});

test('átirat: egymás melletti találatok egy említéssé olvadnak', () => {
  const segments = [seg(0, 'A MOL ma.'), seg(10, 'A MOL holnap.'), seg(20, 'Más téma.'), seg(30, 'Megint más.')];
  const hits = findHits(segments, projectFilter(project({ keywords: ['MOL'] })));
  assert.equal(hits.length, 1);
});
