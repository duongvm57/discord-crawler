import assert from 'node:assert/strict';
import test from 'node:test';
import { request as httpRequest } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiscordApiError } from '../../src/shared/errors.ts';
import type {
  CrawlExportBundle,
  CreateClientOptions,
  DiscordApiClient,
  DiscordRawMessage,
  DoctorOptions,
  DoctorReport,
  FetchMessagesParams,
} from '../../src/shared/types.ts';
import type { CrawlDependencies } from '../../src/crawl/crawler.ts';
import { saveCrawlCheckpoint } from '../../src/crawl/checkpoint.ts';
import { startUiServer, type StartedUiServer } from '../../src/ui/server.ts';
import type { UiServerOptions } from '../../src/ui/types.ts';

function validBundle(outputDir = 'unused', messageCount = 1): CrawlExportBundle {
  return {
    exportedAt: '2024-01-02T00:00:00.000Z',
    guild: { id: '100000000000000001', name: 'Guild' },
    channel: { id: '100000000000000010', name: 'general', topic: null },
    messageCount,
    mediaDownloaded: 0,
    mediaFailed: 0,
    messages: Array.from({ length: messageCount }, (_, index) => ({
      id: String(100000000000001000 + index),
      channelId: '100000000000000010',
      timestamp: '2024-01-01T00:00:00.000Z',
      author: { id: '42', username: 'alice', displayName: 'Alice', bot: false },
      content: `message ${index + 1}`,
      rawContent: `message ${index + 1}`,
      media: [],
      embeds: [],
      forwards: [],
    })),
    threads: [],
  };
}

interface MockClientRecord {
  client: DiscordApiClient;
  closed: () => boolean;
}

function mockClient(overrides: Partial<DiscordApiClient> = {}): MockClientRecord {
  let closed = false;
  return {
    closed: () => closed,
    client: {
      listGuilds: overrides.listGuilds ?? (async () => [{ id: '100000000000000001', name: 'Guild' }]),
      listGuildChannels: overrides.listGuildChannels ?? (async () => [
        { id: '100000000000000010', name: 'general', type: 0 },
      ]),
      listDmChannels: overrides.listDmChannels ?? (async () => [
        { id: '100000000000000020', name: 'dm', type: 1 },
      ]),
      listActiveGuildThreads: overrides.listActiveGuildThreads ?? (async () => []),
      listArchivedThreads: overrides.listArchivedThreads ?? (async () => []),
      fetchMessages: overrides.fetchMessages ?? (async (_channelId: string, _params?: FetchMessagesParams): Promise<DiscordRawMessage[]> => []),
      close: async () => {
        closed = true;
        await overrides.close?.();
      },
    },
  };
}

async function waitFor(predicate: () => boolean, message = 'condition was not met'): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(message);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function rawRequest(input: {
  url: string;
  method: string;
  body?: string;
  headers?: Record<string, string>;
}): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  const target = new URL(input.url);
  return new Promise((resolveRequest, rejectRequest) => {
    const request = httpRequest({
      hostname: target.hostname,
      port: target.port,
      path: `${target.pathname}${target.search}`,
      method: input.method,
      headers: input.headers,
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      response.on('end', () => {
        resolveRequest({
          status: response.statusCode ?? 0,
          body: Buffer.concat(chunks).toString('utf8'),
          headers: response.headers,
        });
      });
    });
    request.on('error', rejectRequest);
    if (input.body !== undefined) {
      request.write(input.body);
    }
    request.end();
  });
}

interface ServerFixture {
  server: StartedUiServer;
  root: string;
  outRoot: string;
  publicDir: string;
  clients: MockClientRecord[];
  clientOptions: Array<CreateClientOptions | undefined>;
  doctorCalls: DoctorOptions[];
}

async function startFixture(t: test.TestContext, overrides: UiServerOptions = {}): Promise<ServerFixture> {
  const root = await mkdtemp(path.join(tmpdir(), 'discord-crawler-ui-server-'));
  const outRoot = path.join(root, 'output');
  const publicDir = path.join(root, 'public');
  await mkdir(publicDir, { recursive: true });
  await mkdir(outRoot, { recursive: true });
  await writeFile(path.join(publicDir, 'index.html'), '<!doctype html><title>UI fixture</title>', 'utf8');
  await writeFile(path.join(publicDir, 'app.js'), 'window.fixture = true;\n', 'utf8');
  await writeFile(path.join(root, 'secret.txt'), 'outside public', 'utf8');

  const clients: MockClientRecord[] = [];
  const clientOptions: Array<CreateClientOptions | undefined> = [];
  const doctorCalls: DoctorOptions[] = [];
  const server = await startUiServer({
    port: 0,
    outRoot,
    publicDir,
    createClient: async (options) => {
      clientOptions.push(options);
      const record = mockClient();
      clients.push(record);
      return record.client;
    },
    runDoctor: async (options) => {
      doctorCalls.push(options ?? {});
      const report: DoctorReport = {
        ok: true,
        host: options?.host ?? '127.0.0.1',
        port: options?.port ?? 41829,
        cdpReachable: true,
        targetFound: true,
        authCaptured: true,
        restarted: options?.restart === true,
        message: 'healthy',
      };
      return report;
    },
    crawlChannel: async (_client, options) => validBundle(options.outputDir),
    writeJsonExport: async (bundle, outputDir) => {
      await mkdir(outputDir, { recursive: true });
      const destination = path.join(outputDir, 'messages.json');
      await writeFile(destination, JSON.stringify(bundle), 'utf8');
      return destination;
    },
    writeMarkdownExport: async (bundle, outputDir) => {
      await mkdir(outputDir, { recursive: true });
      const destination = path.join(outputDir, 'messages.md');
      await writeFile(destination, `# ${bundle.channel.name}\n`, 'utf8');
      return [destination];
    },
    ...overrides,
  });

  t.after(async () => {
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  return { server, root, outRoot, publicDir, clients, clientOptions, doctorCalls };
}

test('UI server serves static assets and blocks traversal outside publicDir', async (t) => {
  const fixture = await startFixture(t);

  const index = await fetch(`${fixture.server.url}/`);
  assert.equal(index.status, 200);
  assert.match(await index.text(), /UI fixture/);
  assert.equal(index.headers.get('x-content-type-options'), 'nosniff');

  const script = await fetch(`${fixture.server.url}/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type') ?? '', /javascript/);

  const missing = await fetch(`${fixture.server.url}/missing.js`);
  assert.equal(missing.status, 404);

  const traversal = await fetch(`${fixture.server.url}/%2e%2e/secret.txt`);
  assert.equal(traversal.status, 404);
  assert.equal((await traversal.text()).includes('outside public'), false);
});

test('doctor, guilds, channels with threads, and DMs use injected clients and close them', async (t) => {
  const archived = { id: '100000000000000102', name: 'archived-thread', type: 11, parentId: '100000000000000010' };
  const active = { id: '100000000000000101', name: 'active-thread', type: 11, parentId: '100000000000000010' };
  const fixtureClients: MockClientRecord[] = [];
  const fixtureClientOptions: Array<CreateClientOptions | undefined> = [];
  const fixture = await startFixture(t, {
    cdpHost: '10.0.0.2',
    cdpPort: 41829,
    createClient: async (options) => {
      fixtureClientOptions.push(options);
      const record = mockClient({
        listGuilds: async () => [{ id: '100000000000000001', name: 'Guild' }],
        listGuildChannels: async () => [
          { id: '100000000000000010', name: 'general', type: 0 },
          { id: '100000000000000011', name: 'random', type: 0 },
        ],
        listDmChannels: async () => [{ id: '100000000000000020', name: 'dm', type: 1 }],
        listActiveGuildThreads: async () => [active, active],
        listArchivedThreads: async (channelId, kind = 'public') => {
          if (channelId === '100000000000000010' && kind === 'public') {
            return [archived, active];
          }
          throw new DiscordApiError('API_FORBIDDEN', 'forbidden', { status: 403 });
        },
      });
      fixtureClients.push(record);
      return record.client;
    },
  });

  const doctor = await fetch(`${fixture.server.url}/api/doctor`);
  assert.equal(doctor.status, 200);
  assert.equal((await doctor.json() as DoctorReport).ok, true);
  assert.deepEqual(fixture.doctorCalls.at(-1), { host: '10.0.0.2', port: 41829 });

  const unconfirmed = await postJson(`${fixture.server.url}/api/doctor/restart`, { confirm: false });
  assert.equal(unconfirmed.status, 400);
  const restart = await postJson(
    `${fixture.server.url}/api/doctor/restart`,
    { confirm: true },
    { origin: fixture.server.url },
  );
  assert.equal(restart.status, 200);
  assert.equal((await restart.json() as DoctorReport).restarted, true);
  assert.deepEqual(fixture.doctorCalls.at(-1), { host: '10.0.0.2', port: 41829, restart: true });

  const guilds = await fetch(`${fixture.server.url}/api/guilds`);
  assert.deepEqual(await guilds.json(), { guilds: [{ id: '100000000000000001', name: 'Guild' }] });

  const channels = await fetch(`${fixture.server.url}/api/guilds/100000000000000001/channels?threads=1`);
  const channelPayload = await channels.json() as {
    channels: Array<{ id: string }>;
    threads: Array<{ id: string; name: string }>;
  };
  assert.equal(channels.status, 200);
  assert.equal(channelPayload.channels.length, 2);
  assert.deepEqual(channelPayload.threads.map((thread) => thread.id), [active.id, archived.id]);

  const withoutThreads = await fetch(`${fixture.server.url}/api/guilds/100000000000000001/channels`);
  assert.deepEqual((await withoutThreads.json() as { threads: unknown[] }).threads, []);

  const dms = await fetch(`${fixture.server.url}/api/dms`);
  assert.deepEqual(await dms.json(), { channels: [{ id: '100000000000000020', name: 'dm', type: 1 }] });

  assert.equal(fixtureClients.length > 0, true);
  assert.equal(fixtureClients.every((client) => client.closed()), true);
  assert.equal(fixtureClientOptions.every((options) => options?.host === '10.0.0.2' && options.port === 41829), true);
});

test('channels with threads tolerates active 403 and skips archived scans for unsupported channel types', async (t) => {
  const archived = { id: '100000000000000102', name: 'archived-thread', type: 11, parentId: '100000000000000010' };
  const archivedCalls: Array<{ channelId: string; kind: 'public' | 'private' }> = [];
  const fixture = await startFixture(t, {
    createClient: async () => mockClient({
      listGuildChannels: async () => [
        { id: '100000000000000010', name: 'general', type: 0 },
        { id: '100000000000000011', name: 'announcements', type: 5 },
        { id: '100000000000000012', name: 'category', type: 4 },
        { id: '100000000000000013', name: 'voice', type: 2 },
        { id: '100000000000000014', name: 'forum', type: 15 },
        { id: '100000000000000015', name: 'media', type: 16 },
        { id: '100000000000000016', name: 'stage', type: 13 },
      ],
      listActiveGuildThreads: async () => {
        throw new DiscordApiError('API_FORBIDDEN', 'active threads forbidden', { status: 403 });
      },
      listArchivedThreads: async (channelId, kind = 'public') => {
        archivedCalls.push({ channelId, kind });
        if (channelId === '100000000000000010' && kind === 'public') {
          return [archived];
        }
        if (kind === 'private') {
          throw new DiscordApiError('API_FORBIDDEN', 'private archived threads forbidden', { status: 403 });
        }
        throw new DiscordApiError('API_HTTP_ERROR', 'archived threads unavailable', { status: 404 });
      },
    }).client,
  });

  const response = await fetch(`${fixture.server.url}/api/guilds/100000000000000001/channels?threads=1`);
  const payload = await response.json() as {
    channels: Array<{ id: string; type: number }>;
    threads: Array<{ id: string }>;
  };

  assert.equal(response.status, 200);
  assert.equal(payload.channels.length, 7);
  assert.deepEqual(payload.threads.map((thread) => thread.id), [archived.id]);
  for (const unsupportedId of ['100000000000000012', '100000000000000013', '100000000000000016']) {
    assert.equal(archivedCalls.some((call) => call.channelId === unsupportedId), false);
  }
  for (const supportedId of ['100000000000000010', '100000000000000011', '100000000000000014', '100000000000000015']) {
    assert.equal(archivedCalls.filter((call) => call.channelId === supportedId).length, 2);
  }
});

test('channels with threads does not swallow active threads 401', async (t) => {
  const fixture = await startFixture(t, {
    createClient: async () => mockClient({
      listActiveGuildThreads: async () => {
        throw new DiscordApiError('API_FORBIDDEN', 'Discord trả về 401 Unauthorized', { status: 401 });
      },
    }).client,
  });

  const response = await fetch(`${fixture.server.url}/api/guilds/100000000000000001/channels?threads=1`);
  const payload = await response.json() as { error: { code: string; message: string } };

  assert.equal(response.status, 500);
  assert.equal(payload.error.code, 'INTERNAL_ERROR');
  assert.match(payload.error.message, /401 Unauthorized/u);
});

test('POST routes reject hostile Origin and Host headers and validate JSON body boundaries', async (t) => {
  const fixture = await startFixture(t);

  const badOrigin = await postJson(
    `${fixture.server.url}/api/doctor/restart`,
    { confirm: true },
    { origin: 'https://evil.example' },
  );
  assert.equal(badOrigin.status, 403);
  assert.equal((await badOrigin.json() as { error: { code: string } }).error.code, 'FORBIDDEN_ORIGIN');

  const badHost = await rawRequest({
    url: `${fixture.server.url}/api/doctor/restart`,
    method: 'POST',
    headers: {
      host: 'evil.example',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(badHost.status, 403);
  assert.equal((JSON.parse(badHost.body) as { error: { code: string } }).error.code, 'FORBIDDEN_HOST');

  const malformed = await rawRequest({
    url: `${fixture.server.url}/api/doctor/restart`,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"confirm":',
  });
  assert.equal(malformed.status, 400);
  assert.equal((JSON.parse(malformed.body) as { error: { code: string } }).error.code, 'INVALID_JSON');

  const oversized = await rawRequest({
    url: `${fixture.server.url}/api/doctor/restart`,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: `{"confirm":true,"padding":"${'x'.repeat(70 * 1024)}"}`,
  });
  assert.equal(oversized.status, 413);

  const missingChannel = await postJson(`${fixture.server.url}/api/crawl`, { format: 'both' });
  assert.equal(missingChannel.status, 400);
  const wrongOption = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general', mediaConcurrency: 0 });
  assert.equal(wrongOption.status, 400);
  const wrongFormat = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general', format: 'pdf' });
  assert.equal(wrongFormat.status, 400);
});

test('HTTP API errors redact sensitive authorization text', async (t) => {
  const token = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
  const fixture = await startFixture(t, {
    createClient: async () => {
      throw new Error(`Authorization: Bearer ${token}`);
    },
  });

  const response = await fetch(`${fixture.server.url}/api/guilds`);
  assert.equal(response.status, 500);
  const payload = await response.json() as { error: { code: string; message: string } };
  assert.equal(payload.error.code, 'INTERNAL_ERROR');
  assert.equal(payload.error.message.includes(token), false);
  assert.match(payload.error.message, /\[REDACTED\]/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('crawl API creates jobs, exposes job routes, writes exports, and serves markdown and JSON downloads', async (t) => {
  const fixture = await startFixture(t, {
    crawlChannel: async (_client, options, dependencies?: CrawlDependencies) => {
      dependencies?.onProgress?.({
        phase: 'crawling_channel',
        messageCount: 1,
        threadCount: 0,
        mediaDownloaded: 0,
        mediaFailed: 0,
        message: 'one message processed',
      });
      return validBundle(options.outputDir);
    },
  });

  const created = await postJson(`${fixture.server.url}/api/crawl`, {
    guild: 'Guild',
    channel: 'general',
    outputName: 'ui-export',
    format: 'both',
    media: 'none',
    includeThreads: false,
  });
  assert.equal(created.status, 202);
  const createdPayload = await created.json() as { job: { jobId: string; status: string; outputName: string } };
  assert.equal(createdPayload.job.outputName, 'ui-export');
  await waitFor(
    () => fixture.server.crawlManager.getJob(createdPayload.job.jobId)?.status === 'completed',
    'crawl job did not complete',
  );

  const jobs = await fetch(`${fixture.server.url}/api/crawl/jobs`);
  const jobsPayload = await jobs.json() as { jobs: Array<{ jobId: string; exportId?: string; status: string }> };
  assert.equal(jobs.status, 200);
  assert.equal(jobsPayload.jobs[0]?.jobId, createdPayload.job.jobId);
  assert.equal(jobsPayload.jobs[0]?.status, 'completed');
  assert.equal(jobsPayload.jobs[0]?.exportId, 'ui-export');

  const job = await fetch(`${fixture.server.url}/api/crawl/jobs/${createdPayload.job.jobId}`);
  assert.equal(job.status, 200);
  assert.equal((await job.json() as { job: { jobId: string } }).job.jobId, createdPayload.job.jobId);
  const missingJob = await fetch(`${fixture.server.url}/api/crawl/jobs/not-a-job`);
  assert.equal(missingJob.status, 404);

  const markdown = await fetch(`${fixture.server.url}/api/exports/ui-export/markdown?download=1`);
  assert.equal(markdown.status, 200);
  assert.match(markdown.headers.get('content-type') ?? '', /text\/markdown/);
  assert.match(markdown.headers.get('content-disposition') ?? '', /attachment/);
  assert.match(await markdown.text(), /general/);

  const json = await fetch(`${fixture.server.url}/api/exports/ui-export/json?download=1`);
  assert.equal(json.status, 200);
  assert.match(json.headers.get('content-type') ?? '', /application\/json/);
  assert.match(json.headers.get('content-disposition') ?? '', /attachment/);
  assert.equal((JSON.parse(await json.text()) as CrawlExportBundle).messageCount, 1);
});

test('crawl API returns 409 while busy and cancel aborts the active job', async (t) => {
  let observedAbort = false;
  const fixture = await startFixture(t, {
    crawlChannel: async (_client, _options, dependencies?: CrawlDependencies) => {
      if (dependencies?.signal === undefined) {
        throw new Error('missing abort signal');
      }
      await new Promise<void>((resolve) => {
        dependencies.signal?.addEventListener('abort', () => {
          observedAbort = true;
          resolve();
        }, { once: true });
      });
      throw Object.assign(new Error('Crawl cancelled.'), { name: 'AbortError' });
    },
  });

  const created = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general', outputName: 'cancel-me' });
  const { job } = await created.json() as { job: { jobId: string } };
  await waitFor(() => fixture.server.crawlManager.getJob(job.jobId)?.status === 'running', 'job did not start');

  const conflict = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'other' });
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json() as { error: { code: string } }).error.code, 'JOB_ALREADY_RUNNING');

  const missingCancel = await postJson(`${fixture.server.url}/api/crawl/jobs/not-a-job/cancel`, {});
  assert.equal(missingCancel.status, 404);
  const cancelled = await postJson(`${fixture.server.url}/api/crawl/jobs/${job.jobId}/cancel`, {});
  assert.equal(cancelled.status, 200);
  const cancelledJob = (await cancelled.json() as { job: { status: string; phase: string } }).job;
  assert.equal(cancelledJob.status, 'cancelled');
  assert.equal(cancelledJob.phase, 'cancelled');
  assert.equal(observedAbort, true);
  await waitFor(() => fixture.clients.every((client) => client.closed()), 'client was not closed');
});

test('server close aborts the active crawl and waits for client cleanup', async (t) => {
  let observedAbort = false;
  let closeStarted = false;
  let releaseClientClose: () => void = () => {};
  const clientCloseGate = new Promise<void>((resolve) => {
    releaseClientClose = resolve;
  });
  const fixture = await startFixture(t, {
    createClient: async () => mockClient({
      close: async () => {
        closeStarted = true;
        await clientCloseGate;
      },
    }).client,
    crawlChannel: async (_client, _options, dependencies?: CrawlDependencies) => {
      if (dependencies?.signal === undefined) {
        throw new Error('missing abort signal');
      }
      await new Promise<void>((resolve) => {
        dependencies.signal?.addEventListener('abort', () => {
          observedAbort = true;
          resolve();
        }, { once: true });
      });
      throw Object.assign(new Error('Crawl cancelled.'), { name: 'AbortError' });
    },
  });

  const created = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general', outputName: 'close-during-crawl' });
  assert.equal(created.status, 202);
  const { job } = await created.json() as { job: { jobId: string } };
  await waitFor(() => fixture.server.crawlManager.getJob(job.jobId)?.status === 'running', 'job did not start');

  let serverCloseSettled = false;
  const closePromise = fixture.server.close().then(() => {
    serverCloseSettled = true;
  });
  await waitFor(() => closeStarted, 'client close did not start');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(observedAbort, true);
  assert.equal(serverCloseSettled, false);

  releaseClientClose();
  await closePromise;
  assert.equal(serverCloseSettled, true);
  assert.equal(fixture.server.crawlManager.getJob(job.jobId)?.status, 'cancelled');
});

test('SSE streams progress snapshots and terminal failure events with sensitive text redacted', async (t) => {
  const token = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
  let continueCrawl: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    continueCrawl = resolve;
  });
  const fixture = await startFixture(t, {
    crawlChannel: async (_client, _options, dependencies?: CrawlDependencies) => {
      dependencies?.onProgress?.({
        phase: 'crawling_channel',
        messageCount: 7,
        threadCount: 0,
        mediaDownloaded: 0,
        mediaFailed: 0,
        message: 'streaming progress',
      });
      await gate;
      throw new Error(`Authorization: Bearer ${token}`);
    },
  });

  const created = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general', outputName: 'sse-export' });
  const { job } = await created.json() as { job: { jobId: string } };
  await waitFor(
    () => fixture.server.crawlManager.getJob(job.jobId)?.phase === 'crawling_channel',
    'job did not emit progress',
  );

  const sse = await fetch(`${fixture.server.url}/api/crawl/jobs/${job.jobId}/events`, {
    signal: AbortSignal.timeout(2_000),
  });
  assert.equal(sse.status, 200);
  assert.match(sse.headers.get('content-type') ?? '', /text\/event-stream/);
  assert.equal(sse.headers.get('cache-control'), 'no-store');
  assert.ok(sse.body !== null);
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const readUntil = async (marker: string): Promise<void> => {
    while (!text.includes(marker)) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    assert.equal(text.includes(marker), true, `SSE stream did not contain ${marker}: ${text}`);
  };

  await readUntil('streaming progress');
  continueCrawl();
  await readUntil('"status":"failed"');
  await readUntil('[REDACTED]');
  await reader.cancel().catch(() => {});

  assert.equal(text.includes(token), false);
  assert.match(text, /event: progress/);
  const failed = fixture.server.crawlManager.getJob(job.jobId);
  assert.equal(failed?.status, 'failed');
  assert.equal(failed?.error?.includes(token), false);
});

test('SSE closes when a running job is cancelled', async (t) => {
  const fixture = await startFixture(t, {
    crawlChannel: async (_client, _options, dependencies?: CrawlDependencies) => {
      if (dependencies?.signal === undefined) {
        throw new Error('missing abort signal');
      }
      await new Promise<void>((resolve) => {
        dependencies.signal?.addEventListener('abort', () => {
          resolve();
        }, { once: true });
      });
      throw Object.assign(new Error('Crawl cancelled.'), { name: 'AbortError' });
    },
  });

  const created = await postJson(`${fixture.server.url}/api/crawl`, { channel: 'general' });
  const { job } = await created.json() as { job: { jobId: string } };
  await waitFor(() => fixture.server.crawlManager.getJob(job.jobId)?.status === 'running', 'job did not start');
  const sse = await fetch(`${fixture.server.url}/api/crawl/jobs/${job.jobId}/events`, {
    signal: AbortSignal.timeout(2_000),
  });
  assert.ok(sse.body !== null);
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const readNext = reader.read();
  text += decoder.decode((await readNext).value, { stream: true });

  await postJson(`${fixture.server.url}/api/crawl/jobs/${job.jobId}/cancel`, {});
  while (!text.includes('"status":"cancelled"')) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  assert.equal(text.includes('"status":"cancelled"'), true);
  await reader.cancel().catch(() => {});
});

test('exports API exposes markdown-only exports and returns 404 for missing JSON', async (t) => {
  const fixture = await startFixture(t);
  const exportDir = path.join(fixture.outRoot, 'markdown-only-api');
  await mkdir(exportDir, { recursive: true });
  const source = validBundle();
  const markdown = [
    '# Discord Conversation Export',
    '',
    '- Guild: **Guild** (`100000000000000001`)',
    '- Channel: **#general** (`100000000000000010`)',
    '- Exported at: 2024-01-02T00:00:00.000Z',
    '- Messages: 1',
    '- Media downloaded: 0',
    '- Media failed: 0',
    '',
    '---',
    '',
    'markdown body',
    '',
  ].join('\n');
  await writeFile(path.join(exportDir, 'messages.md'), markdown, 'utf8');
  await saveCrawlCheckpoint(exportDir, {
    channelId: source.channel.id,
    guildId: source.guild?.id,
    messages: source.messages,
    threads: [],
    completedThreads: [],
  });
  const standaloneDir = path.join(fixture.outRoot, 'markdown-standalone-api');
  await mkdir(standaloneDir, { recursive: true });
  const standaloneMarkdown = [
    '# Discord Conversation Export',
    '',
    '- Guild: **Guild** (`100000000000000001`)',
    '- Channel: **#general** (`100000000000000010`)',
    '- Exported at: 2024-01-03T00:00:00.000Z',
    '- Messages: 3',
    '- Media downloaded: 1',
    '- Media failed: 0',
    '',
    '---',
    '',
    'standalone markdown body',
    '',
  ].join('\n');
  await writeFile(path.join(standaloneDir, 'messages.md'), standaloneMarkdown, 'utf8');

  const list = await fetch(`${fixture.server.url}/api/exports`);
  assert.equal(list.status, 200);
  const listPayload = await list.json() as {
    exports: Array<{ id: string; hasMarkdown: boolean; hasJson: boolean; hasCheckpoint: boolean }>;
  };
  const summary = listPayload.exports.find((entry) => entry.id === 'markdown-only-api');
  assert.equal(summary?.hasMarkdown, true);
  assert.equal(summary?.hasJson, false);
  assert.equal(summary?.hasCheckpoint, true);

  const detail = await fetch(`${fixture.server.url}/api/exports/markdown-only-api`);
  assert.equal(detail.status, 200);
  const detailPayload = await detail.json() as {
    bundle: CrawlExportBundle;
    hasMarkdown: boolean;
    hasJson: boolean;
  };
  assert.equal(detailPayload.hasMarkdown, true);
  assert.equal(detailPayload.hasJson, false);
  assert.equal(detailPayload.bundle.messages.length, 1);
  assert.equal(detailPayload.bundle.channel.name, 'general');

  const markdownResponse = await fetch(`${fixture.server.url}/api/exports/markdown-only-api/markdown`);
  assert.equal(markdownResponse.status, 200);
  assert.equal(await markdownResponse.text(), markdown);

  const jsonResponse = await fetch(`${fixture.server.url}/api/exports/markdown-only-api/json`);
  assert.equal(jsonResponse.status, 404);
  assert.equal((await jsonResponse.json() as { error: { code: string } }).error.code, 'EXPORT_NOT_FOUND');

  const standaloneSummary = listPayload.exports.find((entry) => entry.id === 'markdown-standalone-api');
  assert.equal(standaloneSummary?.hasMarkdown, true);
  assert.equal(standaloneSummary?.hasJson, false);
  assert.equal(standaloneSummary?.hasCheckpoint, false);
  const standaloneDetail = await fetch(`${fixture.server.url}/api/exports/markdown-standalone-api`);
  assert.equal(standaloneDetail.status, 200);
  const standalonePayload = await standaloneDetail.json() as {
    bundle: CrawlExportBundle;
    hasMarkdown: boolean;
    hasJson: boolean;
  };
  assert.equal(standalonePayload.hasMarkdown, true);
  assert.equal(standalonePayload.hasJson, false);
  assert.equal(standalonePayload.bundle.messageCount, 3);
  assert.equal(standalonePayload.bundle.mediaDownloaded, 1);
  assert.deepEqual(standalonePayload.bundle.messages, []);
  assert.deepEqual(standalonePayload.bundle.threads, []);
  const standaloneMarkdownResponse = await fetch(`${fixture.server.url}/api/exports/markdown-standalone-api/markdown`);
  assert.equal(standaloneMarkdownResponse.status, 200);
  assert.equal(await standaloneMarkdownResponse.text(), standaloneMarkdown);
  const standaloneJsonResponse = await fetch(`${fixture.server.url}/api/exports/markdown-standalone-api/json`);
  assert.equal(standaloneJsonResponse.status, 404);
});

test('exports API lists exports, reads bundles, sniffs extensionless images, sandboxes SVG, and blocks traversal', async (t) => {
  const fixture = await startFixture(t);
  const exportDir = path.join(fixture.outRoot, 'export-one');
  const mediaDir = path.join(exportDir, 'media');
  await mkdir(mediaDir, { recursive: true });
  await writeFile(path.join(exportDir, 'messages.json'), JSON.stringify(validBundle()), 'utf8');
  await writeFile(path.join(exportDir, 'messages.md'), '# markdown export\n', 'utf8');
  await writeFile(path.join(exportDir, '.checkpoint.json'), '{"Authorization":"checkpoint secret"}\n', 'utf8');
  await writeFile(path.join(mediaDir, 'png-no-extension'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png')]));
  await writeFile(path.join(mediaDir, 'jpeg-no-extension'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('jpeg')]));
  await writeFile(path.join(mediaDir, 'evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

  const exportsResponse = await fetch(`${fixture.server.url}/api/exports`);
  assert.equal(exportsResponse.status, 200);
  const exportsPayload = await exportsResponse.json() as {
    outRoot: string;
    exports: Array<{ id: string; hasCheckpoint: boolean; hasMarkdown: boolean; hasJson: boolean }>;
  };
  assert.equal(exportsPayload.outRoot, fixture.outRoot);
  assert.equal(exportsPayload.exports[0]?.id, 'export-one');
  assert.equal(exportsPayload.exports[0]?.hasCheckpoint, true);
  assert.equal(exportsPayload.exports[0]?.hasMarkdown, true);
  assert.equal(exportsPayload.exports[0]?.hasJson, true);
  assert.equal(JSON.stringify(exportsPayload).includes('checkpoint secret'), false);

  const bundleResponse = await fetch(`${fixture.server.url}/api/exports/export-one`);
  assert.equal(bundleResponse.status, 200);
  const bundlePayload = await bundleResponse.json() as { id: string; bundle: CrawlExportBundle; hasMarkdown: boolean; hasJson: boolean };
  assert.equal(bundlePayload.id, 'export-one');
  assert.equal(bundlePayload.bundle.channel.name, 'general');
  assert.equal(bundlePayload.hasMarkdown, true);
  assert.equal(bundlePayload.hasJson, true);

  const png = await fetch(`${fixture.server.url}/api/exports/export-one/media/png-no-extension`);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get('content-type'), 'image/png');
  assert.equal(png.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(png.headers.get('content-security-policy'), null);
  await png.arrayBuffer();

  const jpeg = await fetch(`${fixture.server.url}/api/exports/export-one/media/jpeg-no-extension`);
  assert.equal(jpeg.status, 200);
  assert.equal(jpeg.headers.get('content-type'), 'image/jpeg');
  await jpeg.arrayBuffer();

  const svg = await fetch(`${fixture.server.url}/api/exports/export-one/media/evil.svg`);
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.equal(svg.headers.get('content-security-policy'), 'sandbox');
  assert.equal(svg.headers.get('x-content-type-options'), 'nosniff');
  await svg.text();

  const traversal = await fetch(`${fixture.server.url}/api/exports/export-one/media/..%2Fmessages.json`);
  assert.equal(traversal.status === 400 || traversal.status === 404, true);
  assert.equal((await traversal.text()).includes('"messageCount"'), false);

  const invalidExport = await fetch(`${fixture.server.url}/api/exports/..%2Fexport-one`);
  assert.equal(invalidExport.status === 400 || invalidExport.status === 404, true);
});
