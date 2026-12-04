import { tr } from '@/lib/tr';
import { NextResponse } from 'next/server';
import { getMeta, setMeta } from '@/lib/db';
import { runTranscription } from '@/lib/podcast-transcribe';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const LOCK = 'transcribe_lock';
const LOCK_TTL_MS = 10 * 60_000;

/**
 * Podcast-átiratok (lib/podcast-transcribe.ts): friss epizódok felderítése,
 * átirat a napi perckereten belül, kimondott említések kikeresése.
 * A pianificatore ogni RADAR_TRANSCRIBE_MINUTES minuti lo chiama (scripts/scheduler.mjs).
 * Un solo giro alla volta: un episodio lungo può superare l'intervallo.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: tr("non autorizzato") }, { status: 401 });
  }
  const held = await getMeta<string>(LOCK);
  if (held && Date.now() - new Date(held).getTime() < LOCK_TTL_MS) {
    return NextResponse.json({ skipped: true, reason: 'átirat már fut' });
  }
  await setMeta(LOCK, new Date().toISOString());
  try {
    // Időkeret: a futás vége előtt egy perccel nem kezd új epizódba.
    const result = await runTranscription({ deadline: Date.now() + 200_000 });
    return NextResponse.json(result);
  } catch (e) {
    console.error('[podcast] átirat-kör hiba:', e);
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  } finally {
    await setMeta(LOCK, '');
  }
}
