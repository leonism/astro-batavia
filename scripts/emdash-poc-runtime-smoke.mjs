/**
 * Stage 1 EmDash PoC runtime smoke test.
 *
 * Runs against a live `astro dev --config astro.poc.config.mjs` server (local
 * workerd/miniflare bindings). Asserts the gates that a build cannot prove:
 * Worker startup, EmDash init, D1 schema + CRUD, R2 media round-trip, admin
 * availability, public content visibility, and draft isolation.
 *
 * Usage: POC_BASE_URL=http://127.0.0.1:5000 node scripts/emdash-poc-runtime-smoke.mjs
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = (process.env.POC_BASE_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
const EVIDENCE_PATH = process.env.POC_EVIDENCE_PATH || 'emdash-runtime-evidence.json';

/**
 * @typedef {{status: number, contentType: string, location: string, text: string, json: any}} HttpResult
 * @typedef {{base: string, startedAt: string, node: string, checks: Record<string, unknown>, failures: {name: string, detail: unknown}[], finishedAt?: string, ok?: boolean}} Evidence
 */

/** @type {Evidence} */
const evidence = {
  base: BASE,
  startedAt: new Date().toISOString(),
  node: process.version,
  checks: {},
  failures: [],
};

/** @param {string} name @param {unknown} value */
function record(name, value) {
  evidence.checks[name] = value;
  console.log(`::group::evidence ${name}`);
  console.log(JSON.stringify(value, null, 2));
  console.log('::endgroup::');
}

/** @param {string} name @param {unknown} detail */
function fail(name, detail) {
  evidence.failures.push({ name, detail });
  console.error(`[FAIL] ${name}: ${JSON.stringify(detail).slice(0, 2000)}`);
}

/** @param {any} json @returns {any[]} */
const itemsOf = (json) => {
  const items = json?.data?.items;
  return Array.isArray(items) ? items : [];
};

/**
 * @param {string} path
 * @param {RequestInit & {timeout?: number}} [init]
 * @returns {Promise<HttpResult>}
 */
async function request(path, { timeout = 120000, ...options } = {}) {
  const res = await fetch(BASE + path, { ...options, signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  /** @type {any} */
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return {
    status: res.status,
    contentType: res.headers.get('content-type') || '',
    location: res.headers.get('location') || '',
    text,
    json,
  };
}

/** @param {string} token */
const auth = (token) => ({ Authorization: `Bearer ${token}` });

/** @param {string} path @param {{timeout?: number}} [init] */
async function requestBinary(path, { timeout = 120000 } = {}) {
  const res = await fetch(BASE + path, { signal: AbortSignal.timeout(timeout) });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, contentType: res.headers.get('content-type') || '', bytes };
}

/**
 * Proves the EMDASH_ROOMS Durable Object class instantiates: the Worker forwards
 * the upgrade to the named DO, which accepts the socket and closes it with the
 * room's `busy` code because no room state exists yet. Any close code proves the
 * DO ran; a 404/500 or connection error means it did not.
 */
async function checkDurableObject() {
  const token = 'A'.repeat(43); // valid room-token shape, not a real claim
  const url = BASE.replace(/^http/, 'ws') + `/_emdash/api/content/posts/probe/room?token=${token}`;
  return await new Promise((resolve) => {
    /** @type {{url: string, opened: boolean, closeCode: number | null, closeReason: string, error: string | null}} */
    const out = {
      url: url.replace(token, '<token>'),
      opened: false,
      closeCode: null,
      closeReason: '',
      error: null,
    };
    /** @type {WebSocket | undefined} */
    let ws;
    const timer = setTimeout(() => {
      try {
        ws?.close();
      } catch {}
      resolve({ ...out, error: 'timeout' });
    }, 20000);
    try {
      ws = new WebSocket(url);
    } catch (error) {
      clearTimeout(timer);
      return resolve({ ...out, error: error instanceof Error ? error.message : String(error) });
    }
    ws.addEventListener('open', () => {
      out.opened = true;
    });
    ws.addEventListener('close', (event) => {
      clearTimeout(timer);
      resolve({ ...out, closeCode: event.code, closeReason: event.reason });
    });
    ws.addEventListener('error', () => {
      out.error = 'websocket error';
    });
  });
}

async function waitForServer() {
  let last = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const res = await request('/_emdash/api/health', { timeout: 60000 });
      last = res;
      if (res.status === 200 && res.json?.data?.product === 'emdash') return res;
    } catch (error) {
      last = { status: 'network-error', text: String(error) };
    }
    await sleep(5000);
  }
  throw new Error(
    `dev server did not serve /_emdash/api/health in 300s; last=${JSON.stringify(last)?.slice(0, 1000)}`,
  );
}

async function main() {
  // 1. Worker runtime starts and answers.
  const health = await waitForServer();
  record('health', { status: health.status, body: health.json });
  if (
    health.status !== 200 ||
    health.json?.data?.product !== 'emdash' ||
    !health.json?.data?.version
  ) {
    fail('worker-runtime/health', {
      status: health.status,
      body: health.json ?? health.text.slice(0, 500),
    });
    return;
  }

  // 2. Setup is genuinely unset before the dev bootstrap.
  const setupBefore = await request('/_emdash/api/setup/status');
  record('setup-status-before', { status: setupBefore.status, body: setupBefore.json });
  if (setupBefore.status !== 200 || setupBefore.json?.data?.needsSetup !== true) {
    fail('d1/database-init-or-fresh-setup-state', {
      status: setupBefore.status,
      body: setupBefore.json,
    });
  }

  // 3. Admin route redirects to setup while setup is incomplete.
  const adminBefore = await request('/_emdash/admin/', { redirect: 'manual' });
  record('admin-before-setup', { status: adminBefore.status, location: adminBefore.location });
  if (
    ![301, 302, 303, 307, 308].includes(adminBefore.status) ||
    !adminBefore.location.includes('/_emdash/admin/setup')
  ) {
    fail('admin/setup-gate', { status: adminBefore.status, location: adminBefore.location });
  }

  // 4. Dev bootstrap: applies the seed (posts + pages) and creates an admin.
  const bypass = await request('/_emdash/api/setup/dev-bypass?token=1');
  const token = bypass.json?.data?.token;
  record('setup-dev-bypass', {
    status: bypass.status,
    success: bypass.json?.data?.success,
    userCreated: bypass.json?.data?.userCreated,
    user: bypass.json?.data?.user,
    tokenIssued: typeof token === 'string' && token.startsWith('ec_pat_'),
    tokenMasked: typeof token === 'string' ? `${token.slice(0, 8)}…` : null,
    error: bypass.json?.error ?? null,
  });
  if (
    bypass.status !== 200 ||
    bypass.json?.data?.success !== true ||
    typeof token !== 'string' ||
    !token.startsWith('ec_pat_')
  ) {
    fail('cms/setup-and-admin-init', {
      status: bypass.status,
      body: bypass.json ?? bypass.text.slice(0, 500),
    });
    return;
  }
  const admin = auth(token);

  // 5. Token auth resolves to the admin user (D1 users + token tables).
  const me = await request('/_emdash/api/auth/me', { headers: admin });
  record('auth-me', { status: me.status, body: me.json });
  if (
    me.status !== 200 ||
    me.json?.data?.email !== 'dev@emdash.local' ||
    me.json?.data?.role !== 50
  ) {
    fail('cms/auth-init', { status: me.status, body: me.json });
  }

  // 6. D1 schema: seed applied, both collections readable from SQLite.
  const collections = await request('/_emdash/api/schema/collections', { headers: admin });
  const slugs = itemsOf(collections.json).map((item) => item.slug ?? item.name);
  record('schema-collections', { status: collections.status, slugs });
  if (collections.status !== 200 || !slugs.includes('posts') || !slugs.includes('pages')) {
    fail('d1/schema-and-seed', { status: collections.status, slugs, body: collections.json });
  }

  // 7. D1 write: create a draft post.
  const draftTitle = 'Stage 1 Runtime Smoke';
  const created = await request('/_emdash/api/content/posts', {
    method: 'POST',
    headers: { ...admin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: { title: draftTitle },
      slug: 'stage-1-runtime-smoke',
      status: 'draft',
    }),
  });
  const postId = created.json?.data?.item?.id;
  record('content-create-draft', { status: created.status, id: postId, body: created.json });
  if (created.status !== 201 || !postId) {
    fail('d1/content-create', { status: created.status, body: created.json });
    return;
  }

  // 8. Draft isolation before publish: anonymous API reads are refused outright,
  //    and the public site route must not render the draft.
  const draftUnauthList = await request('/_emdash/api/content/posts?limit=100');
  const draftInUnauthList =
    draftUnauthList.status === 200 &&
    itemsOf(draftUnauthList.json).some(
      (item) => item.id === postId || item.slug === 'stage-1-runtime-smoke',
    );
  const pocBeforePublish = await request('/poc');
  const draftInPocBeforePublish = pocBeforePublish.text.includes(draftTitle);
  record('draft-isolation-before-publish', {
    unauthListStatus: draftUnauthList.status,
    draftInUnauthList,
    pocStatus: pocBeforePublish.status,
    draftInPoc: draftInPocBeforePublish,
  });
  if (draftUnauthList.status === 200) {
    fail('security/anonymous-api-content-read', {
      status: draftUnauthList.status,
      body: draftUnauthList.json,
    });
  }
  if (draftInUnauthList || draftInPocBeforePublish) {
    fail('security/draft-isolation', { draftInUnauthList, draftInPocBeforePublish });
  }

  // 9. Publish through the real API (promotes draft -> live).
  const published = await request(`/_emdash/api/content/posts/${postId}/publish`, {
    method: 'POST',
    headers: { ...admin, 'Content-Type': 'application/json' },
    body: '{}',
  });
  record('content-publish', { status: published.status, body: published.json });
  if (published.status !== 200 || published.json?.data?.item?.status !== 'published') {
    fail('d1/content-publish', { status: published.status, body: published.json });
  }

  // 10. Public retrieval: the PoC route renders the published post.
  const pocAfterPublish = await request('/poc');
  const publishedInPoc = pocAfterPublish.text.includes(draftTitle);
  const pocError = /data-testid="error"/.test(pocAfterPublish.text);
  record('public-collection-read', {
    status: pocAfterPublish.status,
    containsPublishedTitle: publishedInPoc,
    rendersError: pocError,
  });
  if (pocAfterPublish.status !== 200 || !publishedInPoc || pocError) {
    fail('cms/public-content-read', {
      status: pocAfterPublish.status,
      containsPublishedTitle: publishedInPoc,
      rendersError: pocError,
      body: pocAfterPublish.text.slice(0, 1000),
    });
  }

  // 11. Draft isolation after publish: a second draft stays invisible publicly.
  const secondDraftTitle = 'Stage 1 Runtime Smoke Draft Only';
  const secondDraft = await request('/_emdash/api/content/posts', {
    method: 'POST',
    headers: { ...admin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: { title: secondDraftTitle },
      slug: 'stage-1-runtime-smoke-draft-only',
      status: 'draft',
    }),
  });
  const secondDraftId = secondDraft.json?.data?.item?.id;
  const pocAfterSecondDraft = await request('/poc');
  const secondDraftInPoc = pocAfterSecondDraft.text.includes(secondDraftTitle);
  const authList = await request('/_emdash/api/content/posts?limit=100', { headers: admin });
  const secondDraftInAuthList = itemsOf(authList.json).some((item) => item.id === secondDraftId);
  record('draft-isolation-after-publish', {
    createStatus: secondDraft.status,
    secondDraftId,
    inPoc: secondDraftInPoc,
    inAuthList: secondDraftInAuthList,
  });
  if (secondDraft.status !== 201 || !secondDraftId || secondDraftInPoc || !secondDraftInAuthList) {
    fail('security/draft-isolation-after-publish', {
      createStatus: secondDraft.status,
      secondDraftId,
      inPoc: secondDraftInPoc,
      inAuthList: secondDraftInAuthList,
    });
  }

  // 12. Single-entry read through the PoC page route.
  const pageEntry = await request('/_emdash/api/content/pages', {
    method: 'POST',
    headers: { ...admin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      data: { title: 'Stage 1 Runtime Page' },
      slug: 'stage-1-runtime-page',
      status: 'draft',
    }),
  });
  const pageId = pageEntry.json?.data?.item?.id;
  let pagePublishedStatus = null;
  if (pageId) {
    const pagePublished = await request(`/_emdash/api/content/pages/${pageId}/publish`, {
      method: 'POST',
      headers: { ...admin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    pagePublishedStatus = pagePublished.status;
  }
  const pocPage = await request('/poc/page/stage-1-runtime-page');
  const pageFound = pocPage.text.includes('Found: yes');
  record('public-entry-read', {
    createStatus: pageEntry.status,
    pageId,
    publishStatus: pagePublishedStatus,
    routeStatus: pocPage.status,
    pageFound,
    body: pocPage.text.slice(0, 500),
  });
  if (
    pageEntry.status !== 201 ||
    !pageId ||
    pagePublishedStatus !== 200 ||
    pocPage.status !== 200 ||
    !pageFound
  ) {
    fail('cms/public-entry-read', {
      createStatus: pageEntry.status,
      pageId,
      publishStatus: pagePublishedStatus,
      pageFound,
    });
  }

  // 13. R2: upload a real PNG, download it back, compare bytes.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  );
  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), 'stage-1-runtime-smoke.png');
  form.append('alt', 'Stage 1 runtime smoke');
  const upload = await request('/_emdash/api/media', {
    method: 'POST',
    headers: admin,
    body: form,
  });
  const mediaItem = upload.json?.data?.item;
  let downloadedHash = null;
  let uploadedHash = createHash('sha256').update(png).digest('hex');
  let downloadStatus = null;
  if (mediaItem?.url) {
    const download = await requestBinary(mediaItem.url);
    downloadStatus = download.status;
    downloadedHash = createHash('sha256').update(download.bytes).digest('hex');
  }
  const mediaList = await request('/_emdash/api/media?limit=10', { headers: admin });
  record('r2-media-round-trip', {
    uploadStatus: upload.status,
    itemId: mediaItem?.id,
    storageKey: mediaItem?.storageKey,
    url: mediaItem?.url,
    downloadStatus,
    uploadedHash,
    downloadedHash,
    bytesMatch: downloadedHash === uploadedHash,
    listStatus: mediaList.status,
    listCount: itemsOf(mediaList.json).length,
  });
  if (
    upload.status !== 201 ||
    !mediaItem?.url ||
    downloadStatus !== 200 ||
    downloadedHash !== uploadedHash
  ) {
    fail('r2/media-round-trip', {
      uploadStatus: upload.status,
      body: upload.json ?? upload.text.slice(0, 500),
      downloadStatus,
      mediaItem,
      downloadedHash,
    });
  }

  // 14. Durable Object binding: EMDASH_ROOMS instantiates and answers the upgrade.
  const durableObject = await checkDurableObject();
  record('durable-object-emdash-rooms', durableObject);
  const doFailed =
    durableObject.error !== null ||
    durableObject.closeCode === null ||
    durableObject.closeCode === 1005 ||
    durableObject.closeCode === 1006;
  if (doFailed) fail('worker/durable-object-init', durableObject);

  // 15. Admin app serves after setup.
  const adminAfter = await request('/_emdash/admin/');
  record('admin-after-setup', {
    status: adminAfter.status,
    contentType: adminAfter.contentType,
    isHtml: adminAfter.contentType.includes('text/html'),
    length: adminAfter.text.length,
  });
  if (
    adminAfter.status !== 200 ||
    !adminAfter.contentType.includes('text/html') ||
    adminAfter.text.length < 100
  ) {
    fail('admin/admin-app', {
      status: adminAfter.status,
      contentType: adminAfter.contentType,
      length: adminAfter.text.length,
    });
  }
  // 16. Markdown negotiation on Worker runtime: same route, different Accept.
  const pocMarkdown = await request('/poc', { headers: { Accept: 'text/markdown' } });
  const markdownContentType = pocMarkdown.contentType;
  const markdownBody = pocMarkdown.text;
  const markdownNegotiated =
    pocMarkdown.status === 200 &&
    markdownContentType.includes('text/markdown') &&
    markdownBody.includes(draftTitle) &&
    !markdownBody.toLowerCase().includes('<!doctype html') &&
    !markdownBody.toLowerCase().includes('<main');
  record('markdown-negotiation', {
    status: pocMarkdown.status,
    contentType: markdownContentType,
    hasPublishedTitle: markdownBody.includes(draftTitle),
    looksLikeMarkdown: !markdownBody.toLowerCase().includes('<!doctype html'),
  });
  if (!markdownNegotiated) {
    fail('worker/markdown-negotiation', {
      status: pocMarkdown.status,
      contentType: markdownContentType,
      body: markdownBody.slice(0, 500),
    });
  }

  const setupAfter = await request('/_emdash/api/setup/status');
  record('setup-status-after', { status: setupAfter.status, body: setupAfter.json });
  if (setupAfter.status !== 200 || setupAfter.json?.data?.needsSetup !== false) {
    fail('cms/setup-complete', { status: setupAfter.status, body: setupAfter.json });
  }
}

try {
  await main();
} catch (error) {
  fail('unhandled', {
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : null,
  });
}

evidence.finishedAt = new Date().toISOString();
evidence.ok = evidence.failures.length === 0;
writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2));
console.log(`RUNTIME_EVIDENCE_JSON=${JSON.stringify(evidence)}`);
console.log(
  evidence.ok
    ? 'STAGE1_RUNTIME_SMOKE=PASS'
    : `STAGE1_RUNTIME_SMOKE=FAIL (${evidence.failures.length} gate(s))`,
);
process.exit(evidence.ok ? 0 : 1);
