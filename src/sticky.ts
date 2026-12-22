const marker = '<!-- hear-the-pr:comparison -->';

interface Comment {
  id: number;
  body?: string;
  user?: { login?: string };
}

interface StickyOptions {
  apiURL: string;
  repository: string;
  pull: number;
  token: string;
  body: string;
  request?: typeof fetch;
}

/** Use the workflow bot's marked comment, with no repository-content permission. */
export async function updateSticky(options: StickyOptions): Promise<'posted' | 'updated' | 'unavailable'> {
  if (!options.token) return 'unavailable';
  const { apiURL, repository, pull, token } = options;
  const parts = repository.split('/');
  if (parts.length !== 2 || parts.some(part => !/^[\w.-]+$/u.test(part))
    || !Number.isSafeInteger(pull) || pull < 1) throw new Error('Invalid pull request context.');

  const api = apiURL.replace(/\/$/u, '') + `/repos/${parts.map(encodeURIComponent).join('/')}/issues`;
  const list = `${api}/${pull}/comments`;
  const request = options.request ?? fetch;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  async function send(url: string, method: 'GET' | 'PATCH' | 'POST', body?: string): Promise<Response | undefined> {
    const response = await request(url, {
      method, headers, ...(body !== undefined && { body }), redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return response;
    await response.body?.cancel();
    if ([401, 403, 404].includes(response.status) && response.headers.get('x-ratelimit-remaining') !== '0'
      && !response.headers.has('retry-after')) return undefined;
    throw new Error(`GitHub comment request failed (HTTP ${response.status}).`);
  }

  const body = JSON.stringify({ body: `${marker}\n${options.body}` });
  for (let page = 1; ; page++) {
    const response = await send(`${list}?per_page=100&page=${page}`, 'GET');
    if (!response) return 'unavailable';
    const comments = await response.json() as Comment[];
    const existing = comments.find(comment => comment.user?.login === 'github-actions[bot]'
      && comment.body?.startsWith(`${marker}\n`) && Number.isSafeInteger(comment.id));
    if (existing) {
      const updated = await send(`${api}/comments/${existing.id}`, 'PATCH', body);
      await updated?.body?.cancel();
      return updated ? 'updated' : 'unavailable';
    }
    if (!response.headers.get('link')?.includes('rel="next"')) break;
  }
  const posted = await send(list, 'POST', body);
  await posted?.body?.cancel();
  return posted ? 'posted' : 'unavailable';
}
