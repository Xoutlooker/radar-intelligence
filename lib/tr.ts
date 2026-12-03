// ---------------------------------------------------------------------------
// A felület fordítása: tr('Refresh now') → „Frissítés most”, ha a telepítés
// nyelve magyar.
//
// A nyelv a telepítésé, nem a felhasználóé: RADAR_UI_LANG=hu (szerver) — a
// böngészőbe a gyökérlayout írja ki (<html data-ui-lang>), így a szerveren
// és a böngészőben renderelt szöveg ugyanaz (nincs hidratálási eltérés), és a
// tr() bárhol hívható, hook és await nélkül.
//
// A felhasználónként választható nyelv (sr_locale süti) továbbra is működik a
// kulcsos szótárra (lib/i18n-dict.ts) és a kétnyelvű olasz/angol szövegekre;
// alapértéke a telepítés nyelve.
// ---------------------------------------------------------------------------

import { HU_TEXT } from './i18n-hu-text';

export type UiLang = 'en' | 'hu';

declare global {
  interface Window { __RADAR_UI_LANG?: string }
}

/** A telepítés felületi nyelve. */
export function uiLang(): UiLang {
  // A böngészőben a <html data-ui-lang> attribútum már minden szkript előtt ott van;
  // a window-változó csak tartalék.
  const v = typeof window !== 'undefined'
    ? (document.documentElement?.dataset.uiLang ?? window.__RADAR_UI_LANG)
    : process.env.RADAR_UI_LANG;
  return v === 'hu' ? 'hu' : 'en';
}

/** Angol felirat → a telepítés nyelvén. Ismeretlen szöveg: marad angolul. */
export function tr(en: string): string {
  if (uiLang() !== 'hu') return en;
  return HU_TEXT[en] ?? en;
}

/** Ugyanaz, megadott nyelvre (a felhasználó által választott nyelvhez). */
export function trTo(lang: string, en: string): string {
  return lang === 'hu' ? (HU_TEXT[en] ?? en) : en;
}

/**
 * Kétnyelvű (olasz/angol) szöveg a választott nyelven; magyarul az angol
 * szöveg fordítása. A régi L(lang, it, en) segédek ezt hívják.
 */
export function pick(lang: string, it: string, en: string): string {
  if (lang === 'it') return it;
  return trTo(lang, en);
}

/**
 * Szöveg behelyettesítéssel: a kulcs a forrásszöveg {0}, {1}… helyőrzőkkel,
 * így a fordítás a szórendet is átrendezheti.
 */
export function trf(en: string, ...args: unknown[]): string {
  return tr(en).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}

/** pick() behelyettesítéssel: az angol ág kulcsa {0}, {1}… helyőrzőket tartalmaz. */
export function pickf(lang: string, it: string, en: string, ...args: unknown[]): string {
  if (lang === 'it') return it;
  return trTo(lang, en).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}

/** Dátum- és számformázás a felület nyelvén (a korábbi rögzített 'en-US' helyett). */
export function uiLocale(): 'hu-HU' | 'en-US' {
  return uiLang() === 'hu' ? 'hu-HU' : 'en-US';
}
