const marker = '<!-- spoken-diff:comparison -->';

interface Comment {
  id: number;
  body?: string;
  user?: { id?: number; login?: string };
}

interface CommentConnection {
  nodes: { id: string; body: string; viewerDidAuthor: boolean }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface StickyOptions {
  apiURL: string;
  repository: string;
  pull: number;
  token: string;
  body: string;
  /** The composite action supplies this only for its built-in installation token. */
  builtinToken?: boolean;
  request?: typeof fetch;
}

/** Use the authenticated author's marked comment, with no repository-content permission. */
export async function updateSticky(options: StickyOptions): Promise<'posted' | 'updated' | 'unavailable'> {
  if (!options.token) return 'unavailable';
  const { apiURL, repository, pull, token } = options;
  const parts = repository.split('/');
  if (parts.length !== 2 || parts.some(part => !/^[\w.-]+$/u.test(part))
    || !Number.isSafeInteger(pull) || pull < 1) throw new Error('Invalid pull request context.');

  const base = apiURL.replace(/\/$/u, '');
  const api = base + `/repos/${parts.map(encodeURIComponent).join('/')}/issues`;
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

  const text = `${marker}\n${options.body}`;
  const body = JSON.stringify({ body: text });
  async function post() {
    const posted = await send(list, 'POST', body);
    await posted?.body?.cancel();
    return posted ? 'posted' as const : 'unavailable' as const;
  }
  async function useCommentOwnership(): Promise<'posted' | 'updated' | 'unavailable'> {
    const graphql = base.replace(/\/api\/v3$/u, '/api') + '/graphql';
    async function query<T>(queryText: string, variables: Record<string, string | number | null>): Promise<T | undefined> {
      const response = await send(graphql, 'POST', JSON.stringify({ query: queryText, variables }));
      const result = await response?.json() as { data?: T; errors?: unknown[] } | undefined;
      return result?.errors?.length ? undefined : result?.data;
    }
    let cursor: string | null = null;
    do {
      const data: { repository?: { pullRequest?: { comments: CommentConnection } } } | undefined = await query(
        `query ($owner: String!, $repo: String!, $pull: Int!, $cursor: String) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $pull) {
              comments(first: 100, after: $cursor) {
                nodes { id body viewerDidAuthor }
                pageInfo { hasNextPage endCursor }
              }
            }
          }
        }`, { owner: parts[0]!, repo: parts[1]!, pull, cursor },
      );
      const comments: CommentConnection | undefined = data?.repository?.pullRequest?.comments;
      if (!comments) return 'unavailable';
      const owned = comments.nodes.find(comment => comment.viewerDidAuthor && comment.body.startsWith(`${marker}\n`));
      if (owned) {
        const updated = await query<{ updateIssueComment?: { issueComment?: { id: string } } }>(
          `mutation ($id: ID!, $body: String!) {
            updateIssueComment(input: { id: $id, body: $body }) { issueComment { id } }
          }`, { id: owned.id, body: text },
        );
        return updated?.updateIssueComment?.issueComment?.id === owned.id ? 'updated' : 'unavailable';
      }
      if (!comments.pageInfo.hasNextPage) return post();
      if (cursor === comments.pageInfo.endCursor) return 'unavailable';
      cursor = comments.pageInfo.endCursor;
    } while (cursor);
    return 'unavailable';
  }

  const identity = await send(`${base}/user`, 'GET');
  const author = identity ? await identity.json() as Comment['user']
    : options.builtinToken ? { login: 'github-actions[bot]' } : undefined;
  if (typeof author?.login !== 'string' || !author.login) return useCommentOwnership();
  const login = author.login.toLowerCase();
  for (let page = 1; ; page++) {
    const response = await send(`${list}?per_page=100&page=${page}`, 'GET');
    if (!response) return 'unavailable';
    const comments = await response.json() as Comment[];
    const existing = comments.find(comment => (author.id !== undefined && comment.user?.id !== undefined
      ? comment.user.id === author.id : comment.user?.login?.toLowerCase() === login)
      && comment.body?.startsWith(`${marker}\n`) && Number.isSafeInteger(comment.id));
    if (existing) {
      const updated = await send(`${api}/comments/${existing.id}`, 'PATCH', body);
      await updated?.body?.cancel();
      return updated ? 'updated' : 'unavailable';
    }
    if (!response.headers.get('link')?.includes('rel="next"')) break;
  }
  return post();
}
