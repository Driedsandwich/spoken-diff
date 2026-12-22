import { describe, expect, it, vi } from 'vitest';
import { updateSticky } from '../src/sticky.ts';

const base = { apiURL: 'http://127.0.0.1', repository: 'example/shop', pull: 25, token: 'dummy', body: 'Comparison' };
const marker = '<!-- hear-the-pr:comparison -->';

describe('sticky report publishing', () => {
  it('creates one marked comment on the first run and edits it on the next run', async () => {
    let body: string | undefined;
    const request = vi.fn(async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      if (init?.method === 'GET') return Response.json(body ? [{ id: 17, body, user: { login: 'github-actions[bot]' } }] : []);
      body = (JSON.parse(String(init?.body)) as { body: string }).body;
      return new Response(null, { status: 204 });
    });
    expect(await updateSticky({ ...base, request })).toBe('posted');
    expect(await updateSticky({ ...base, request, body: 'Refreshed' })).toBe('updated');
    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'GET', 'PATCH']);
    expect(request.mock.calls[3]?.[0]).toMatch(/\/issues\/comments\/17$/u);
    expect(body).toBe(`${marker}\nRefreshed`);
  });

  it('ignores an unowned marker and finds the bot comment on the next page', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ id: 11, body: `${marker}\nOther`, user: { login: 'reporter' } }],
        { headers: { Link: '<http://127.0.0.1/?page=2>; rel="next"' } }))
      .mockResolvedValueOnce(Response.json([{ id: 22, body: `${marker}\nOld`, user: { login: 'github-actions[bot]' } }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await updateSticky({ ...base, request })).toBe('updated');
    expect(request.mock.calls[1]?.[0]).toMatch(/page=2$/u);
    expect(request.mock.calls[2]?.[0]).toMatch(/\/issues\/comments\/22$/u);
  });

  it('treats denied writes as a clean fallback', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect(await updateSticky({ ...base, request })).toBe('unavailable');
  });

  it('surfaces service failures instead of silently reporting missing permissions', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
    await expect(updateSticky({ ...base, request })).rejects.toThrow('HTTP 503');
  });
});
