import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** A local speech engine that writes one audio file from plain speech text. */
export interface SpeechProvider {
  readonly name: string;
  readonly extension: 'wav' | 'aiff';
  available(): Promise<boolean>;
  synthesize(text: string, destination: string): Promise<void>;
}

function run(command: string, args: string[], input: string, timeout: number): Promise<boolean> {
  return new Promise(resolveRun => {
    const child = spawn(command, args, { stdio: ['pipe', 'ignore', 'ignore'], timeout, killSignal: 'SIGKILL' });
    child.on('error', () => resolveRun(false));
    child.on('close', code => resolveRun(code === 0));
    child.stdin.on('error', () => { /* The process may exit before reading input. */ });
    child.stdin.end(input, 'utf8');
  });
}

async function verifyAudio(command: string, args: string[], path: string, text = ''): Promise<void> {
  if (!await run(command, args, text, 120_000) || !((await stat(path).catch(() => undefined))?.size)) {
    throw new Error(`${command} could not create an audio clip.`);
  }
}

export class EspeakNgProvider implements SpeechProvider {
  readonly name = 'espeak-ng';
  readonly extension = 'wav';

  available(): Promise<boolean> {
    return run(this.name, ['--version'], '', 5_000);
  }

  synthesize(text: string, destination: string): Promise<void> {
    const path = resolve(destination);
    // At the default speed the role is easily missed. Slower speech with a gap between words keeps it audible.
    return verifyAudio(this.name, ['-b', '1', '-s', '130', '-g', '6', '-w', path, '--stdin'], path, text);
  }
}

export class SayProvider implements SpeechProvider {
  readonly name = 'say';
  readonly extension = 'aiff';

  async available(): Promise<boolean> {
    return process.platform === 'darwin' && await run(this.name, ['-v', '?'], '', 5_000);
  }

  async synthesize(text: string, destination: string): Promise<void> {
    const path = resolve(destination);
    const temp = await mkdtemp(join(tmpdir(), 'hear-say-'));
    try {
      const script = join(temp, 'speech.txt');
      // Keep page text from becoming a speech synthesizer command.
      await writeFile(script, text.replace(/[\[\]]/gu, ' '));
      await verifyAudio(this.name, ['-f', script, '-o', path], path);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
}

/** Select the first working local adapter. Return undefined when neither is installed. */
export async function findSpeechProvider(): Promise<SpeechProvider | undefined> {
  for (const provider of [new EspeakNgProvider(), new SayProvider()]) {
    if (await provider.available()) return provider;
  }
  return undefined;
}
