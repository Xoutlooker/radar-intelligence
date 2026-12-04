// A magyar felület lefedettsége: minden tr()/trf()/pick() szövegnek legyen fordítása.
//
// A kódot statikusan olvassuk (TypeScript-fával), így egy új, lefordítatlan
// felirat már a tesztben kiderül, nem a képernyőn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ts from 'typescript';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { HU_TEXT } from '../lib/i18n-hu-text';
import { HU } from '../lib/i18n-hu';
import { tr, trf, trTo, pick, pickf } from '../lib/tr';
import { MCP_TOOLS } from '../lib/mcp';
import { MCP_PROMPTS } from '../lib/mcp-prompts';

const ROOT = join(__dirname, '..');
const SKIP = new Set(['lib/i18n-hu-text.ts', 'lib/i18n-hu.ts', 'lib/i18n-dict.ts', 'lib/tr.ts']);

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  if (f === 'node_modules' || f.startsWith('.')) return [];
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !f.endsWith('.d.ts') ? [p] : [];
});

/** A kódban fordításra jelölt szövegek: tr(x), trf(x, …), pickf(l, it, x, …), L/pick(…, x), t(kulcs, x). */
function uiStrings() {
  const found = new Map<string, string>();
  const dynamic: string[] = [];
  const lit = (n: ts.Node | undefined) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);
  for (const file of ['app', 'components', 'lib'].flatMap((d) => walk(join(ROOT, d)))) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');
    if (SKIP.has(rel)) continue;
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const name = n.expression.text;
        const a = n.arguments;
        const where = `${rel}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
        let arg: ts.Node | undefined;
        if ((name === 'tr' || name === 'trUi') && a.length === 1) arg = a[0];
        else if (name === 'trf' && a.length >= 1) arg = a[0];
        else if (name === 'pickf' && a.length >= 3) arg = a[2];
        if (arg) {
          const v = lit(arg);
          if (v === null) dynamic.push(where); else found.set(v, where);
        } else if ((name === 'L' || name === 'pick') && (a.length === 2 || a.length === 3)) {
          const en = lit(a[a.length - 1]);
          if (en !== null && /[A-Za-z]/.test(en)) found.set(en, where);
        } else if (name === 't' && a.length === 2) {
          const key = lit(a[0]); const fb = lit(a[1]);
          if (key !== null && fb !== null && !(key in HU)) found.set(fb, where);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { found, dynamic };
}

test('minden felirat le van fordítva magyarra', () => {
  const { found } = uiStrings();
  assert.ok(found.size > 1500, `gyanúsan kevés szöveg: ${found.size}`);
  const missing = [...found].filter(([s]) => !(s in HU_TEXT)).map(([s, w]) => `${w}  ${JSON.stringify(s)}`);
  assert.deepEqual(missing, [], `fordítás nélküli szövegek (lib/i18n-hu-text.ts):\n${missing.join('\n')}`);
});

test('a tr()/trf() mindig szövegliterált kap, hogy a szótár kulcsa ellenőrizhető legyen', () => {
  assert.deepEqual(uiStrings().dynamic, []);
});

test('a fordítások nem üresek, és a helyőrzők nem vesznek el, nem keletkeznek újak', () => {
  for (const [src, hu] of Object.entries(HU_TEXT)) {
    assert.ok(hu.trim() || !src.trim(), `üres fordítás: ${JSON.stringify(src)}`);
    const ph = (s: string) => new Set(s.match(/\{\d+\}/g) ?? []);
    for (const p of ph(hu)) assert.ok(ph(src).has(p), `ismeretlen helyőrző ${p}: ${JSON.stringify(src)}`);
  }
});

test('az MCP-eszközök és promptok leírása a felületen magyarul jelenik meg', () => {
  for (const x of [...MCP_TOOLS, ...MCP_PROMPTS]) {
    assert.ok(x.title in HU_TEXT, `MCP cím: ${x.title}`);
    assert.ok(x.description in HU_TEXT, `MCP leírás: ${x.description}`);
  }
});

test('tr/trf/pick: a nyelv a telepítésé (RADAR_UI_LANG)', () => {
  const prev = process.env.RADAR_UI_LANG;
  try {
    delete process.env.RADAR_UI_LANG;
    assert.equal(tr('Refresh now'), 'Refresh now');
    assert.equal(trf('Remove {0}', 'X'), 'Remove X');
    process.env.RADAR_UI_LANG = 'hu';
    assert.equal(tr('Refresh now'), 'Frissítés most');
    assert.equal(trf('Remove {0}', 'X'), 'X eltávolítása');
    assert.equal(tr('ismeretlen szöveg'), 'ismeretlen szöveg');
  } finally {
    if (prev === undefined) delete process.env.RADAR_UI_LANG; else process.env.RADAR_UI_LANG = prev;
  }
  assert.equal(trTo('hu', 'Refresh now'), 'Frissítés most');
  assert.equal(trTo('en', 'Refresh now'), 'Refresh now');
  assert.equal(pick('it', 'Aggiorna', 'Refresh now'), 'Aggiorna');
  assert.equal(pick('hu', 'Aggiorna', 'Refresh now'), 'Frissítés most');
  assert.equal(pickf('hu', 'x', 'Remove {0}', 'Y'), 'Y eltávolítása');
  assert.equal(pickf('it', 'Rimuovi Y', 'Remove {0}', 'Y'), 'Rimuovi Y');
});

test('PDF: a beágyazott betűtípussal az ő és az ű megmarad', async () => {
  const { sanitize } = await import('../lib/report-pdf');
  assert.equal(sanitize('Hőség, tűz — „idézet” és 1 323'), 'Hőség, tűz — „idézet” és 1 323');
  // amit a betűtípus nem tud (emoji, CJK), az továbbra is kimarad
  assert.equal(sanitize('ok 🚀 漢字'), 'ok');
});

test('exportok: a tárolt szavak (hangnem, szint, kvadráns) és az országnevek magyarul', async () => {
  const { sentimentWord } = await import('../lib/export-data');
  const { countryName } = await import('../lib/country-codes');
  const prev = process.env.RADAR_UI_LANG;
  try {
    process.env.RADAR_UI_LANG = 'hu';
    assert.equal(sentimentWord('negative'), 'negatív');
    assert.equal(sentimentWord('neutra'), 'semleges');
    assert.equal(sentimentWord('Watch'), 'Figyelendő');
    assert.equal(sentimentWord('Rising stars'), HU_TEXT['Rising stars']);
    assert.equal(sentimentWord('ismeretlen'), 'ismeretlen');
    assert.equal(countryName('hu'), 'Magyarország');
    delete process.env.RADAR_UI_LANG;
    assert.equal(sentimentWord('neutra'), 'neutra');
    assert.equal(countryName('hu'), 'Hungary');
  } finally {
    if (prev === undefined) delete process.env.RADAR_UI_LANG; else process.env.RADAR_UI_LANG = prev;
  }
});

test('nincs rögzített olasz dátum- és számformátum: magyar telepítésen hu-HU', () => {
  // toLocaleString('it-IT') magyar felületen olasz hónapneveket írna ki („gen”, „feb”).
  const bad: string[] = [];
  for (const file of ['app', 'components', 'lib'].flatMap((d) => walk(join(ROOT, d)))) {
    const rel = relative(ROOT, file);
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/toLocale\w*\(\s*'it-IT'/.test(line)) bad.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('a háttérfolyamat naplója és a hibaüzenetek magyarul', () => {
  const prev = process.env.RADAR_UI_LANG;
  try {
    process.env.RADAR_UI_LANG = 'hu';
    assert.equal(tr('Progetto non trovato'), 'A projekt nem található');
    assert.equal(tr('not authorized'), 'nincs jogosultság');
    assert.equal(trf('[pipeline] ingestion completata: {0} nuove mention', 12), '[pipeline] gyűjtés kész: 12 új említés');
  } finally {
    if (prev === undefined) delete process.env.RADAR_UI_LANG; else process.env.RADAR_UI_LANG = prev;
  }
  const sched = readFileSync(join(ROOT, 'scripts/scheduler.mjs'), 'utf8');
  assert.match(sched, /RADAR_UI_LANG === 'hu'/);
  const compose = readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8');
  const schedulerBlock = compose.slice(compose.indexOf('  scheduler:'));
  assert.match(schedulerBlock, /RADAR_UI_LANG: \$\{RADAR_UI_LANG:-hu\}/);
});
