import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { EspeakNgProvider } from '../src/audio.ts';
import { pageAudioScriptLines } from '../src/core/render.ts';
import type { PageReport } from '../src/core/types.ts';
import { comparePages } from '../src/report.ts';
import type { AudioClip, Cue, Side } from '../src/app/types.ts';

const exec = promisify(execFile);
const speech = new EspeakNgProvider();
const output = 'src/app/generated';
const sampleRate = 22_050;

function samples(wave: Buffer): Buffer {
  if (wave.toString('ascii', 0, 4) !== 'RIFF' || wave.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected a WAV clip from eSpeak NG.');
  }
  let validFormat = false;
  for (let offset = 12; offset + 8 <= wave.length;) {
    const kind = wave.toString('ascii', offset, offset + 4);
    const length = wave.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + length;
    if (end > wave.length) break;
    if (kind === 'fmt ' && length >= 16) {
      validFormat = wave.readUInt16LE(start) === 1 && wave.readUInt16LE(start + 2) === 1
        && wave.readUInt32LE(start + 4) === sampleRate && wave.readUInt16LE(start + 14) === 16;
    }
    if (kind === 'data' && validFormat && length > 0 && length % 2 === 0) return wave.subarray(start, end);
    offset = end + length % 2;
  }
  throw new Error('Expected 22.05 kHz mono PCM from eSpeak NG.');
}

async function buildClip(page: PageReport, side: Side, staging: string): Promise<AudioClip> {
  const script = pageAudioScriptLines(page, side);
  const wavePath = join(staging, `${side}.wav`);
  const rawPath = join(staging, `${side}.pcm`);
  const mp3Path = join(staging, `${side}.mp3`);
  const cues: Cue[] = [];
  const chunks: Buffer[] = [];
  const gap = Buffer.alloc(Math.round(sampleRate * 0.12) * 2);
  let frames = 0;
  for (const line of script) {
    if (!line.text) continue;
    await speech.synthesize(line.text, wavePath);
    const pcm = samples(await readFile(wavePath));
    const start = frames / sampleRate;
    frames += pcm.length / 2;
    cues.push({ ...line, start, end: frames / sampleRate });
    chunks.push(pcm, gap);
    frames += gap.length / 2;
  }
  await writeFile(rawPath, Buffer.concat(chunks));
  await exec('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', rawPath,
    '-c:a', 'libmp3lame', '-ar', '16000', '-b:a', '16k', mp3Path], { timeout: 30_000 });
  return {
    mp3: (await readFile(mp3Path)).toString('base64'),
    transcript: script.map(line => line.text).join('\n'),
    cues,
  };
}

async function main(): Promise<void> {
  if (!await speech.available()) throw new Error('Install eSpeak NG to build the example audio.');
  await exec('ffmpeg', ['-version'], { timeout: 5_000 }).catch(() => {
    throw new Error('Install FFmpeg with MP3 encoding support to build the example audio.');
  });
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, '.build-'));
  try {
    // Frame the collection heading and product area where the changes occur.
    const clip = { x: 224, y: 80, width: 832, height: 320 };
    const screenshots = new Map<Side, string>();
    const [shop] = await comparePages({ folder: 'sample/before' }, { folder: 'sample/after' }, ['/'],
      (_, side) => ({
        onReadingSnapshot: async page => {
          const png = await page.screenshot({ scale: 'css', clip });
          screenshots.set(side, png.toString('base64'));
        },
      }));
    if (!shop || !shop.changes.length) throw new Error('The shop comparison did not produce findings.');
    const asset = async (side: Side) => ({
      screenshot: { png: screenshots.get(side)!, origin: { x: clip.x, y: clip.y } },
      audio: await buildClip(shop, side, staging),
    });
    const [before, after] = await Promise.all([asset('before'), asset('after')]);
    const screenshotsMatch = before.screenshot.png === after.screenshot.png;
    const visual = await comparePages({ folder: 'sample/visual-before' }, { folder: 'sample/visual-after' }, ['/']);
    await Promise.all([
      writeFile(join(output, 'shop.json'), JSON.stringify({
        schemaVersion: 1,
        pages: [{ ...shop, media: { before, after }, ...(screenshotsMatch && { screenshotsMatch }) }],
      })),
      writeFile(join(output, 'visual.json'), JSON.stringify({ schemaVersion: 1, pages: visual })),
    ]);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

await main();
