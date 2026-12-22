import { describe, expect, it, vi } from 'vitest';
import { findSpeechProvider } from '../src/audio.ts';

describe('optional speech engines', () => {
  it('returns no provider when neither local executable is available', async () => {
    vi.stubEnv('PATH', '');
    try {
      await expect(findSpeechProvider()).resolves.toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
