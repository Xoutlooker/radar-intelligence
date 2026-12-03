// ---------------------------------------------------------------------------
// Beszédfelismerés (speech-to-text) podcastokhoz.
//
// Bármilyen OpenAI-kompatibilis /audio/transcriptions végponttal működik:
//   - OpenAI (whisper-1, gpt-4o-mini-transcribe …)
//   - Groq (whisper-large-v3, whisper-large-v3-turbo) — STT_BASE_URL=https://api.groq.com/openai/v1
//   - saját szerver, pl. faster-whisper alapú OpenAI-kompatibilis szolgáltatás
//     (STT_BASE_URL=http://stt:8000/v1, kulcs nélkül)
//
// A hangot ffmpeg-gel mono, 16 kHz-es, 32 kbps-os darabokra vágjuk (alapból
// 10 perc ≈ 2,4 MB), így a 25 MB-os feltöltési korlát sosem gond, és a darabok
// párhuzamosan mehetnek. A darabok kezdőideje hozzáadódik az időbélyegekhez.
// ---------------------------------------------------------------------------

import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { TranscriptSegment } from '@/lib/db/schema';

const OPENAI = 'https://api.openai.com/v1';

export function sttConfig() {
  const baseUrl = (process.env.STT_BASE_URL || OPENAI).replace(/\/$/, '');
  const apiKey = process.env.STT_API_KEY || (baseUrl === OPENAI ? process.env.OPENAI_API_KEY : '') || '';
  return {
    baseUrl,
    apiKey,
    model: process.env.STT_MODEL || 'whisper-1',
    language: process.env.STT_LANGUAGE || 'hu',
    chunkSec: Math.max(60, (Number(process.env.STT_CHUNK_MINUTES) || 10) * 60),
    concurrency: Math.max(1, Number(process.env.STT_CONCURRENCY) || 2),
    /** Be van állítva? Felhőszolgáltatáshoz kulcs kell; saját szerverhez elég a cím. */
    enabled: Boolean(apiKey || process.env.STT_BASE_URL),
  };
}

/** A hangfájl letöltése, legfeljebb maxBytes méretig. */
export async function downloadAudio(url: string, dest: string, maxBytes = 400 * 1024 * 1024): Promise<number> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RadarBot/1.0; podcast monitoring)' },
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!res.ok || !res.body) throw new Error(`letöltés: HTTP ${res.status}`);
  const declared = Number(res.headers.get('content-length'));
  if (declared > maxBytes) throw new Error(`túl nagy hangfájl (${Math.round(declared / 1e6)} MB)`);
  let seen = 0;
  const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream);
  body.on('data', (c: Buffer) => {
    seen += c.length;
    if (seen > maxBytes) body.destroy(new Error('túl nagy hangfájl'));
  });
  await pipeline(body, createWriteStream(dest));
  return seen;
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += String(d); });
    p.on('error', (e) => reject(new Error(`${cmd} nem indítható (${e.message}) — telepítve van?`)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} hiba (${code}): ${err.slice(-300)}`))));
  });
}

/** Mono, 16 kHz, 32 kbps MP3 darabok; a fájlnevek sorrendje az időrend. */
export async function splitAudio(input: string, outDir: string, chunkSec: number): Promise<string[]> {
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'libmp3lame', '-b:a', '32k',
    '-f', 'segment', '-segment_time', String(chunkSec), '-reset_timestamps', '1',
    join(outDir, 'part%04d.mp3'),
  ]);
  return (await readdir(outDir)).filter((f) => /^part\d{4}\.mp3$/.test(f)).sort().map((f) => join(outDir, f));
}

type VerboseJson = { text?: string; duration?: number; segments?: { start: number; end: number; text: string }[] };

/** Egy darab átirata. Ha a szolgáltatás nem ad szakaszokat, a darab egésze egy szakasz. */
async function transcribeChunk(file: string, offset: number, chunkSec: number, cfg: ReturnType<typeof sttConfig>): Promise<TranscriptSegment[]> {
  const data = await readFile(file);
  let verbose = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    const fd = new FormData();
    fd.set('file', new Blob([data], { type: 'audio/mpeg' }), 'audio.mp3');
    fd.set('model', cfg.model);
    if (cfg.language) fd.set('language', cfg.language);
    fd.set('response_format', verbose ? 'verbose_json' : 'json');
    if (verbose) fd.append('timestamp_granularities[]', 'segment');
    const res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
      body: fd,
      signal: AbortSignal.timeout(5 * 60_000),
    });
    if (res.ok) {
      const j = await res.json() as VerboseJson;
      if (j.segments?.length) {
        return j.segments
          .map((s) => ({ s: offset + s.start, e: offset + s.end, t: s.text.trim() }))
          .filter((s) => s.t);
      }
      const t = (j.text ?? '').trim();
      return t ? [{ s: offset, e: offset + (j.duration ?? chunkSec), t }] : [];
    }
    const body = await res.text().catch(() => '');
    // Egyes modellek (pl. gpt-4o-*-transcribe) nem adnak verbose_json-t: egyszerű json-nal újra.
    if (res.status === 400 && verbose && /response_format|verbose_json|timestamp/i.test(body)) {
      verbose = false;
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1) ** 2));
      continue;
    }
    throw new Error(`átirat: HTTP ${res.status} ${body.slice(0, 200)}`);
  }
  throw new Error('átirat: a szolgáltatás többszöri próbálkozásra sem válaszolt');
}

/** Egy hangfájl (URL) átirata, időbélyegekkel. */
export async function transcribeUrl(audioUrl: string): Promise<{ segments: TranscriptSegment[]; minutes: number }> {
  const cfg = sttConfig();
  if (!cfg.enabled) throw new Error('nincs beállítva beszédfelismerés (STT_API_KEY / STT_BASE_URL)');
  const dir = await mkdtemp(join(tmpdir(), 'radar-stt-'));
  try {
    const src = join(dir, 'source');
    await downloadAudio(audioUrl, src);
    const chunksDir = join(dir, 'chunks');
    await mkdir(chunksDir);
    const chunks = await splitAudio(src, chunksDir, cfg.chunkSec);
    if (chunks.length === 0) throw new Error('a hangfájlból nem lett feldolgozható darab');

    const results: TranscriptSegment[][] = new Array(chunks.length);
    let next = 0;
    const worker = async () => {
      while (next < chunks.length) {
        const i = next++;
        results[i] = await transcribeChunk(chunks[i], i * cfg.chunkSec, cfg.chunkSec, cfg);
      }
    };
    await Promise.all(Array.from({ length: Math.min(cfg.concurrency, chunks.length) }, worker));

    // Percek: az utolsó darab valódi hossza a fájlméretből (32 kbps → 4000 bájt/s).
    const lastBytes = (await stat(chunks[chunks.length - 1])).size;
    const seconds = (chunks.length - 1) * cfg.chunkSec + Math.min(cfg.chunkSec, lastBytes / 4000);
    return { segments: results.flat(), minutes: Math.round((seconds / 60) * 10) / 10 };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
