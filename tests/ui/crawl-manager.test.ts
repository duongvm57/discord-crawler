import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  CrawlExportBundle,
  DiscordApiClient,
  DiscordRawMessage,
  FetchMessagesParams,
} from '../../src/shared/types.ts';
import type { CrawlDependencies } from '../../src/crawl/crawler.ts';
import { CrawlJobManager, CrawlJobManagerError } from '../../src/ui/crawl-manager.ts';
import type { CrawlJobSummary, CrawlProgressEvent } from '../../src/ui/types.ts';

function emptyBundle(outputDir: string): CrawlExportBundle {
  return {
    exportedAt: '2024-01-02T00:00:00.000Z',
    guild: { id: '100000000000000001', name: 'Guild' },
    channel: { id: '100000000000000010', name: 'general', topic: null },
    messageCount: 3,
    mediaDownloaded: 2,
    mediaFailed: 1,
    messages: [],
    threads: [],
  };
}

function mockClient(onClose?: () => void): DiscordApiClient {
  return {
    listGuilds: async () => [],
    listGuildChannels: async () => [],
    listDmChannels: async () => [],
    listActiveGuildThreads: async () => [],
    listArchivedThreads: async () => [],
    fetchMessages: async (_channelId: string, _params?: FetchMessagesParams): Promise<DiscordRawMessage[]> => [],
    close: async () => {
      onClose?.();
    },
  };
}

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-ui-manager-'));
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

test('crawl manager runs a job, forwards progress, writes exports, sanitizes output, and closes client', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  let closed = false;
  const seenClientOptions: unknown[] = [];
  const seenCrawl: Array<{ options: unknown; dependencies?: CrawlDependencies }> = [];
  const writtenJson: string[] = [];
  const writtenMarkdown: string[] = [];
  const manager = new CrawlJobManager({
    outRoot,
    cdpHost: '127.0.0.2',
    cdpPort: 41829,
    createClient: async (options) => {
      seenClientOptions.push(options);
      return mockClient(() => {
        closed = true;
      });
    },
    crawlChannel: async (_client, options, dependencies) => {
      seenCrawl.push({ options, dependencies });
      dependencies?.onProgress?.({
        phase: 'crawling_channel',
        messageCount: 3,
        threadCount: 1,
        mediaDownloaded: 2,
        mediaFailed: 1,
        message: 'halfway',
      });
      return emptyBundle(options.outputDir);
    },
    writeJsonExport: async (_bundle, outputDir) => {
      writtenJson.push(outputDir);
      return path.join(outputDir, 'messages.json');
    },
    writeMarkdownExport: async (_bundle, outputDir) => {
      writtenMarkdown.push(outputDir);
      return [path.join(outputDir, 'messages.md')];
    },
  });

  const queued = manager.startJob({
    guild: 'Guild',
    channel: '#general',
    outputName: '../thiết kế/archived',
    format: 'json',
    media: 'none',
    includeThreads: false,
    limit: 10,
    after: '100000000000000000',
    before: '100000000000000999',
    resume: true,
    mediaConcurrency: 2,
  });
  const events: CrawlProgressEvent[] = [];
  manager.subscribe(queued.jobId, (event) => {
    events.push(event);
  });

  await waitFor(() => manager.getJob(queued.jobId)?.status === 'completed', 'job did not complete');

  const outputName = 'thiết-kế-archived';
  assert.equal(queued.outputName, outputName);
  assert.equal(queued.outputDir, path.join(outRoot, outputName));
  assert.deepEqual(seenClientOptions, [{ host: '127.0.0.2', port: 41829 }]);
  assert.equal(seenCrawl.length, 1);
  assert.deepEqual(seenCrawl[0]?.options, {
    guild: 'Guild',
    channel: '#general',
    outputDir: path.join(outRoot, outputName),
    format: 'json',
    media: 'none',
    includeThreads: false,
    limit: 10,
    after: '100000000000000000',
    before: '100000000000000999',
    resume: true,
    mediaConcurrency: 2,
  });
  assert.equal(seenCrawl[0]?.dependencies?.signal instanceof AbortSignal, true);
  assert.deepEqual(writtenJson, [path.join(outRoot, outputName)]);
  assert.deepEqual(writtenMarkdown, []);
  const completed = manager.getJob(queued.jobId);
  assert.equal(completed?.exportId, outputName);
  assert.equal(completed?.phase, 'done');
  assert.equal(completed?.messageCount, 3);
  assert.equal(completed?.mediaDownloaded, 2);
  assert.equal(completed?.mediaFailed, 1);
  assert.equal(events.some((event) => event.phase === 'crawling_channel' && event.messageCount === 3), true);
  assert.equal(events.at(-1)?.status, 'completed');
  assert.equal(closed, true);
});

test('crawl manager rejects concurrent jobs and cancel propagates AbortSignal', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  let closed = false;
  let observedAbort = false;
  const manager = new CrawlJobManager({
    outRoot,
    createClient: async () => mockClient(() => {
      closed = true;
    }),
    crawlChannel: async (_client, _options, dependencies) => {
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

  const first = manager.startJob({ channel: 'general' });
  await waitFor(() => manager.getJob(first.jobId)?.status === 'running', 'job did not start');
  assert.throws(
    () => manager.startJob({ channel: 'other' }),
    (error) => error instanceof CrawlJobManagerError && error.code === 'JOB_ALREADY_RUNNING',
  );

  const cancelled = manager.cancelJob(first.jobId);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.phase, 'cancelled');
  assert.equal(observedAbort, true);
  await waitFor(() => closed, 'client was not closed');
  assert.equal(manager.getJob(first.jobId)?.status, 'cancelled');
});

test('crawl manager rejects a new job until a cancelled crawl finishes client cleanup', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  let fetchStarted = false;
  let closeStarted = false;
  let closeFinished = false;
  let resolveFetch: (messages: DiscordRawMessage[]) => void = () => {};
  let releaseClose: () => void = () => {};
  const fetchGate = new Promise<DiscordRawMessage[]>((resolve) => {
    resolveFetch = resolve;
  });
  const closeGate = new Promise<void>((resolve) => {
    releaseClose = resolve;
  });
  const client: DiscordApiClient = {
    listGuilds: async () => [],
    listGuildChannels: async () => [],
    listDmChannels: async () => [],
    listActiveGuildThreads: async () => [],
    listArchivedThreads: async () => [],
    fetchMessages: async () => {
      fetchStarted = true;
      return fetchGate;
    },
    close: async () => {
      closeStarted = true;
      await closeGate;
      closeFinished = true;
    },
  };
  const manager = new CrawlJobManager({
    outRoot,
    createClient: async () => client,
    crawlChannel: async (crawlClient, options) => {
      await crawlClient.fetchMessages(options.channel, { limit: 1 });
      return emptyBundle(options.outputDir);
    },
    writeJsonExport: async () => 'messages.json',
    writeMarkdownExport: async () => [],
  });

  const first = manager.startJob({ channel: 'general', outputName: 'first-job' });
  await waitFor(() => fetchStarted, 'fetchMessages did not start');
  manager.cancelJob(first.jobId);
  assert.throws(
    () => manager.startJob({ channel: 'other', outputName: 'overlapping-job' }),
    (error) => error instanceof CrawlJobManagerError && error.code === 'JOB_ALREADY_RUNNING',
  );

  resolveFetch([]);
  await waitFor(() => closeStarted, 'client close did not start');
  assert.throws(
    () => manager.startJob({ channel: 'other', outputName: 'cleanup-overlap-job' }),
    (error) => error instanceof CrawlJobManagerError && error.code === 'JOB_ALREADY_RUNNING',
  );

  releaseClose();
  let second: CrawlJobSummary | undefined;
  await waitFor(() => {
    try {
      second = manager.startJob({ channel: 'other', outputName: 'second-job' });
      return true;
    } catch (error) {
      if (error instanceof CrawlJobManagerError && error.code === 'JOB_ALREADY_RUNNING') {
        return false;
      }
      throw error;
    }
  }, 'manager did not accept a job after cleanup finished');
  assert.equal(closeFinished, true);
  assert.equal(second?.outputName, 'second-job');
  await waitFor(() => manager.getJob(second?.jobId ?? '')?.status === 'completed', 'second job did not complete');
  await manager.close();
});

test('crawl manager can cancel a queued job before it connects', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  let createClientCalls = 0;
  const manager = new CrawlJobManager({
    outRoot,
    createClient: async () => {
      createClientCalls += 1;
      return mockClient();
    },
  });

  const job = manager.startJob({ channel: 'general' });
  const cancelled = manager.cancelJob(job.jobId);
  assert.equal(cancelled.status, 'cancelled');
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(createClientCalls, 0);
  assert.equal(manager.getJob(job.jobId)?.status, 'cancelled');
});

test('crawl manager redacts sensitive failure text in job state and progress events', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  const token = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
  const manager = new CrawlJobManager({
    outRoot,
    createClient: async () => mockClient(),
    crawlChannel: async () => {
      throw new Error(`Authorization: Bearer ${token}`);
    },
  });

  const job = manager.startJob({ channel: 'general' });
  const events: CrawlProgressEvent[] = [];
  manager.subscribe(job.jobId, (event) => {
    events.push(event);
  });
  await waitFor(() => manager.getJob(job.jobId)?.status === 'failed', 'job did not fail');

  const failed = manager.getJob(job.jobId);
  assert.equal(failed?.phase, 'failed');
  assert.equal(failed?.error?.includes(token), false);
  assert.match(failed?.error ?? '', /\[REDACTED\]/);
  const serializedEvents = JSON.stringify(events);
  assert.equal(serializedEvents.includes(token), false);
  assert.match(serializedEvents, /\[REDACTED\]/);
});

test('crawl manager retains at most twenty recent jobs', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  const manager = new CrawlJobManager({
    outRoot,
    createClient: async () => mockClient(),
    crawlChannel: async (_client, options) => emptyBundle(options.outputDir),
    writeJsonExport: async () => 'messages.json',
    writeMarkdownExport: async () => [],
  });

  for (let index = 0; index < 23; index += 1) {
    const job = manager.startJob({ channel: `channel-${index}`, outputName: `job-${index}` });
    await waitFor(() => manager.getJob(job.jobId)?.status === 'completed', `job ${index} did not complete`);
  }

  const jobs = manager.listJobs();
  assert.equal(jobs.length, 20);
  assert.equal(jobs.some((job) => job.outputName === 'job-0'), false);
  assert.equal(jobs.some((job) => job.outputName === 'job-22'), true);
});
