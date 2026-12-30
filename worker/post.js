/* recast-post - publishes the LinkedIn and Threads versions through Buffer.

   The Buffer key is a Worker secret and never reaches the browser. ReCast is a
   public site, so every call needs the pairing token kept on the owner's own
   devices; only its SHA-256 is stored here. It posts to a LinkedIn PAGE named
   PAGE_NAME and nothing else: a personal profile connected by mistake is
   refused, so the owner's own name can never appear on a post. Threads posts go only to
   the account named THREADS_NAME. */

const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';
const MAX_PIC = 8 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const ALLOWED = ['https://recast.yourcardjourney.store', 'http://localhost:9777', 'http://127.0.0.1:9777'];

class Problem extends Error {
  constructor(message, status = 400, unsure = false) { super(message); this.status = status; this.unsure = unsure; }
}

const cors = (origin) => ({
  'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
  'Cache-Control': 'no-store',
});

async function sha(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function gql(env, query, variables, publishing) {
  let r, j;
  try {
    r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.BUFFER_API_KEY}` },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(25000),
    });
    j = await r.json();
  } catch (e) {
    throw new Problem('Buffer did not answer.', 502, !!publishing);
  }
  if (r.status === 401 || j.errors?.[0]?.extensions?.code === 'UNAUTHORIZED') throw new Problem('Buffer did not accept the saved key.', 502);
  if (r.status === 429) throw new Problem('Buffer is busy. Try again in a few minutes.', 429);
  if (j.errors?.length || !j.data) throw new Problem(j.errors?.[0]?.message || 'Buffer returned an error.', 502, !!publishing);
  return j.data;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function listChannels(env, service) {
  if (!env.BUFFER_API_KEY) throw new Problem('The Buffer key is not saved yet.', 503);
  const { account } = await gql(env, '{ account { organizations { id } } }');
  const found = [];
  for (const org of account.organizations) {
    const { channels } = await gql(env,
      'query($o: OrganizationId!) { channels(input: { organizationId: $o }) { id name displayName service type isDisconnected isLocked } }', { o: org.id });
    for (const c of channels) if (c.service === service) found.push({ ...c, org: org.id });
  }
  return found;
}
const named = (c, name) => [c.name, c.displayName].some((n) => norm(n) === norm(name));

async function findPage(env) {
  const all = await listChannels(env, 'linkedin');
  const c = all.find((x) => x.type === 'page' && named(x, env.PAGE_NAME));
  if (!c) throw new Problem(all.some((x) => x.type !== 'page')
    ? `Buffer has your personal LinkedIn profile, not the ${env.PAGE_NAME} page. Connect the page.`
    : `The ${env.PAGE_NAME} page is not connected in Buffer yet.`, 503);
  if (c.isDisconnected || c.isLocked) throw new Problem('Buffer lost its LinkedIn connection. Reconnect the page in Buffer.', 503);
  return { id: c.id, org: c.org };
}

async function findThreads(env) {
  const all = await listChannels(env, 'threads');
  // The username only: a display name can be the same on two accounts.
  const c = all.find((x) => norm(x.name) === norm(env.THREADS_NAME));
  if (!c) throw new Problem(all.length
    ? `Buffer has a different Threads account. Connect @${env.THREADS_NAME}.`
    : `@${env.THREADS_NAME} is not connected in Buffer yet.`, 503);
  if (c.isDisconnected || c.isLocked) throw new Problem('Buffer lost its Threads connection. Reconnect it in Buffer.', 503);
  return { id: c.id, org: c.org };
}

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

async function upload(env, org, file) {
  const ext = TYPES[file.type];
  if (!ext) throw new Problem('Use a JPG, PNG or WebP picture.');
  if (file.size > MAX_PIC) throw new Problem('That picture is over 8 MB.');
  const r = await fetch(UPLOADS, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.BUFFER_API_KEY}`,
      'Tus-Resumable': '1.0.0',
      'Content-Type': 'application/offset+octet-stream',
      'Upload-Length': String(file.size),
      'Upload-Metadata': `filename ${b64('picture.' + ext)},organizationId ${b64(org)}`,
    },
    body: await file.arrayBuffer(),
  });
  if (r.status === 403) throw new Problem('The Buffer key cannot upload pictures. Make a new key with every permission ticked.', 502);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) throw new Problem('Buffer could not read that picture.', 502);
  return j.id;
}

async function publish(env, form) {
  const threads = form.get('to') === 'threads';
  const pic = form.get('picture');
  const hasPic = pic && typeof pic === 'object' && pic.size;
  let parts;
  if (threads) {
    try { parts = JSON.parse(String(form.get('parts') || '')); } catch (e) { parts = null; }
    if (!Array.isArray(parts) || !parts.length || parts.some((t) => typeof t !== 'string' || !t.trim())) throw new Problem('There is no text to post.');
    if (parts.some((t) => [...t].length > 500)) throw new Problem('Threads allows 500 characters in each post.');
  } else {
    parts = [String(form.get('text') || '').trim()];
    if (!parts[0]) throw new Problem('There is no text to post.');
    if (parts[0].length > 3000) throw new Problem('LinkedIn allows 3,000 characters. Shorten the post.');
  }

  const to = threads ? await findThreads(env) : await findPage(env);
  // The same text twice within ten minutes is a double tap or a retry, not a new post.
  const dup = 'posted:' + (threads ? 'th:' : '') + (await sha(parts.join('\n\n')));
  if (await env.RC.get(dup)) throw new Problem('This post was already sent in the last 10 minutes.', 409);

  const input = { channelId: to.id, text: parts[0], schedulingType: 'automatic', mode: 'shareNow' };
  if (hasPic) input.assets = [{ image: { id: await upload(env, to.org, pic) } }];
  else if (!threads) {
    const url = parts[0].match(/https?:\/\/[^\s<>()]+/);
    if (url) input.metadata = { linkedin: { linkAttachment: { url: url[0].replace(/[.,!?;:]+$/, '') } } };
  }
  // Buffer publishes a chain from this list, first post included. The picture goes on the first post.
  if (parts.length > 1) input.metadata = { threads: { thread: parts.map((text, i) => ({ text, assets: i ? [] : input.assets || [] })) } };

  await env.RC.put(dup, '1', { expirationTtl: 600 });
  try {
    const { createPost: r } = await gql(env,
      'mutation($i: CreatePostInput!) { createPost(input: $i) { ... on PostActionSuccess { post { id status } } ... on MutationError { message } } }',
      { i: input }, true);
    if (!r?.post) throw new Problem(r?.message || 'Buffer refused the post.', 422);
    return { id: r.post.id, status: r.post.status };
  } catch (e) {
    // Only a definite refusal may be retried at once. No answer could still mean it was posted.
    if (!e.unsure) await env.RC.delete(dup);
    throw e;
  }
}

export default {
  async fetch(request, env) {
    const h = cors(request.headers.get('Origin') || '');
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...h } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!token || (await sha(token)) !== env.PAIR_HASH) return json({ error: 'This device is not allowed to post.' }, 401);

    const path = new URL(request.url).pathname;
    try {
      if (request.method === 'GET' && path === '/status') { await (new URL(request.url).searchParams.get('to') === 'threads' ? findThreads : findPage)(env); return json({ ready: true }); }
      if (request.method === 'POST' && path === '/post') return json(await publish(env, await request.formData()));
      const m = path.match(/^\/post\/([\w-]+)$/);
      if (request.method === 'GET' && m) {
        const { post } = await gql(env, 'query($id: PostId!) { post(input: { id: $id }) { status externalLink error { message } } }', { id: m[1] });
        return json({ status: post.status, link: post.externalLink, error: post.error?.message });
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      if (e instanceof Problem) return json({ error: e.message, unsure: e.unsure }, e.status);
      return json({ error: 'Something went wrong while posting.', unsure: true }, 500);
    }
  },
};
