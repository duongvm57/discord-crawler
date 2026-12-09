import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiscordApiError } from '../../src/shared/errors.ts';
import type {
  CrawlOptions,
  DiscordApiClient,
  DiscordChannel,
  DiscordGuild,
  DiscordRawMessage,
  DiscordThread,
  FetchMessagesParams,
} from '../../src/shared/types.ts';
import { crawlChannel, fetchMessageWindow } from '../../src/crawl/crawler.ts';
import { resolveTimeBoundary, snowflakeFromUnixMilliseconds, DISCORD_EPOCH_MS } from '../../src/crawl/snowflake.ts';

const guild: DiscordGuild = { id: '100000000000000001', name: 'Guild' };
const channel: DiscordChannel = { id: '100000000000000010', name: 'general', type: 0, topic: 'Topic' };
const ID_BASE = 100000000000001000n;

function snowflake(index: number): string {
  return (ID_BASE + BigInt(index)).toString();
}

function timestamp(index: number): string {
  return new Date(Date.parse('2024-01-01T00:00:00.000Z') + index * 60_000).toISOString();
}

function rawMessage(
  index: number,
  overrides: Partial<DiscordRawMessage> & { reactions?: unknown } = {},
): DiscordRawMessage {
  return {
    id: snowflake(index),
    channel_id: channel.id,
    author: { id: '42', username: 'alice', global_name: 'Alice' },
    content: `message ${index}`,
    timestamp: timestamp(index),
    type: 0,
    ...overrides,
  };
}

function compareIds(left: string, right: string): number {
  const diff = BigInt(left) - BigInt(right);
  return diff < 0n ? -1 : diff > 0n ? 1 : 0;
}

function queryMessages(
  messages: readonly DiscordRawMessage[],
  params: FetchMessagesParams | undefined,
): DiscordRawMessage[] {
  const limit = params?.limit ?? 50;
  const ascending = [...messages].sort((left, right) => compareIds(left.id, right.id));
  const before = params?.before;
  if (before !== undefined) {
    return ascending
      .filter((message) => compareIds(message.id, before) < 0)
      .sort((left, right) => compareIds(right.id, left.id))
      .slice(0, limit);
  }
  const after = params?.after;
  if (after !== undefined) {
    return ascending
      .filter((message) => compareIds(message.id, after) > 0)
      .slice(0, limit)
      .sort((left, right) => compareIds(right.id, left.id));
  }
  return ascending
    .sort((left, right) => compareIds(right.id, left.id))
    .slice(0, limit);
}

function mockClient(input: {
  messagesByChannel: Record<string, DiscordRawMessage[]>;
  activeThreads?: DiscordThread[];
  archivedPublicThreads?: DiscordThread[];
  privateArchivedError?: unknown;
  onFetch?: (channelId: string, params: FetchMessagesParams | undefined, callCount: number) => void | Promise<void>;
}): { client: DiscordApiClient; fetchCalls: Array<{ channelId: string; params?: FetchMessagesParams }> } {
  const fetchCalls: Array<{ channelId: string; params?: FetchMessagesParams }> = [];
  return {
    fetchCalls,
    client: {
      listGuilds: async () => [guild],
      listGuildChannels: async (guildId: string) => guildId === guild.id ? [channel] : [],
      listDmChannels: async () => [],
      listActiveGuildThreads: async () => input.activeThreads ?? [],
      listArchivedThreads: async (_channelId: string, kind?: 'public' | 'private') => {
        if (kind === 'private' && input.privateArchivedError !== undefined) {
          throw input.privateArchivedError;
        }
        return kind === 'private' ? [] : input.archivedPublicThreads ?? [];
      },
      fetchMessages: async (channelId: string, params?: FetchMessagesParams) => {
        fetchCalls.push({ channelId, params });
        await input.onFetch?.(channelId, params, fetchCalls.length);
        return queryMessages(input.messagesByChannel[channelId] ?? [], params);
      },
      close: async () => {},
    },
  };
}

function crawlOptions(outputDir: string, overrides: Partial<CrawlOptions> = {}): CrawlOptions {
  return {
    guild: guild.name,
    channel: channel.name,
    outputDir,
    format: 'both',
    media: 'none',
    includeThreads: false,
    resume: false,
    mediaConcurrency: 4,
    ...overrides,
  };
}

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-crawl-'));
}

async function startImageServer(): Promise<{ server: Server; origin: string }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(Buffer.from('png'));
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

test('crawler paginates backwards, honors limit, sorts output old-to-new, and strips reactions', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 12 }, (_, index) => rawMessage(index + 1, {
    reactions: [{ count: 1 }],
  }));
  const { client, fetchCalls } = mockClient({
    messagesByChannel: { [channel.id]: messages },
  });

  const bundle = await crawlChannel(client, crawlOptions(outputDir, { limit: 7 }));

  assert.equal(bundle.messageCount, 7);
  assert.deepEqual(bundle.messages.map((message) => message.id), [6, 7, 8, 9, 10, 11, 12].map(snowflake));
  assert.equal(fetchCalls[0]?.params?.before, undefined);
  assert.equal(fetchCalls[0]?.params?.limit, 7);
  assert.equal('reactions' in bundle, false);
  assert.equal(JSON.stringify(bundle).includes('reactions'), false);
  assert.equal(bundle.channel.topic, 'Topic');
});

test('pagination terminates when the API keeps returning the same batch', async () => {
  const duplicateBatch = Array.from({ length: 100 }, (_, index) => rawMessage(index + 1));
  let calls = 0;
  let batches = 0;
  const fixture = mockClient({ messagesByChannel: {} });
  fixture.client.fetchMessages = async () => {
    calls += 1;
    return duplicateBatch;
  };

  const collected = await fetchMessageWindow(fixture.client, channel.id, {}, async () => {
    batches += 1;
  });

  assert.equal(calls, 2);
  assert.equal(batches, 1);
  assert.equal(collected.length, 100);
});

test('crawler applies after/before windows with correct Discord pagination direction', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 20 }, (_, index) => {
    const minute = index + 1;
    const timestampMs = Date.parse('2024-01-01T00:00:00.000Z') + minute * 60_000;
    return {
      ...rawMessage(minute),
      id: snowflakeFromUnixMilliseconds(timestampMs),
      timestamp: new Date(timestampMs).toISOString(),
      content: `timed ${minute}`,
    };
  });
  const { client, fetchCalls } = mockClient({
    messagesByChannel: { [channel.id]: messages },
  });

  const bundle = await crawlChannel(client, crawlOptions(outputDir, {
    after: '2024-01-01T00:05:00.000Z',
    before: '2024-01-01T00:15:00.000Z',
  }));

  assert.deepEqual(
    bundle.messages.map((message) => message.content),
    Array.from({ length: 9 }, (_, index) => `timed ${index + 6}`),
  );
  assert.equal(fetchCalls[0]?.params?.before, resolveTimeBoundary('2024-01-01T00:15:00.000Z'));
  assert.equal(fetchCalls[0]?.params?.after, undefined);
});

test('crawler converts ISO time filters to snowflakes and paginates forward after a boundary', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 8 }, (_, index) => rawMessage(index + 1));
  const { client, fetchCalls } = mockClient({
    messagesByChannel: { [channel.id]: messages },
  });
  const afterSnowflake = snowflake(3).slice(0, 17).padEnd(18, '0');

  const bundle = await crawlChannel(client, crawlOptions(outputDir, {
    after: '2024-01-01T00:03:00.000Z',
    limit: 3,
  }));

  const expectedBoundary = ((BigInt(Date.parse('2024-01-01T00:03:00.000Z')) - DISCORD_EPOCH_MS) << 22n).toString();
  assert.equal(fetchCalls[0]?.params?.after, expectedBoundary);
  assert.notEqual(fetchCalls[0]?.params?.after, '2024-01-01T00:03:00.000Z');
  assert.equal(bundle.messages.length <= 3, true);
  assert.equal(resolveTimeBoundary(afterSnowflake), afterSnowflake);
  assert.equal(snowflakeFromUnixMilliseconds(DISCORD_EPOCH_MS), '0');
});

test('crawler downloads media immediately after each pagination batch', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = await startImageServer();
  t.after(async () => new Promise<void>((resolveClose) => fixture.server.close(() => resolveClose())));

  const messages = Array.from({ length: 105 }, (_, index) => rawMessage(index + 1, {
    attachments: [{
      id: `att-${index + 1}`,
      filename: `image-${index + 1}.png`,
      content_type: 'image/png',
      size: 3,
      url: `${fixture.origin}/image-${index + 1}.png`,
    }],
  }));
  let observedFirstBatchMediaBeforeSecondFetch = false;
  const { client } = mockClient({
    messagesByChannel: { [channel.id]: messages },
    onFetch: async (channelId, params) => {
      if (channelId === channel.id && params?.before !== undefined && !observedFirstBatchMediaBeforeSecondFetch) {
        observedFirstBatchMediaBeforeSecondFetch = true;
        const files = await readdir(path.join(outputDir, 'media'));
        assert.equal(files.length, 100);
      }
    },
  });

  const bundle = await crawlChannel(client, crawlOptions(outputDir, {
    media: 'images',
    mediaConcurrency: 8,
  }));

  assert.equal(bundle.messageCount, 105);
  assert.equal(observedFirstBatchMediaBeforeSecondFetch, true);
  const mediaFiles = await readdir(path.join(outputDir, 'media'));
  assert.equal(mediaFiles.length, 105);
  assert.equal(bundle.mediaDownloaded, 105);
});

test('crawler deduplicates active, archived, and message-created threads and tolerates private archived 403', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const threadOne: DiscordThread = {
    id: '100000000000000101',
    name: 'incident-thread',
    type: 11,
    parentId: channel.id,
  };
  const threadTwo: DiscordThread = {
    id: '100000000000000102',
    name: 'archived-thread',
    type: 11,
    parentId: channel.id,
    archived: true,
  };
  const parent = rawMessage(1, {
    thread: {
      id: threadOne.id,
      name: threadOne.name,
      type: threadOne.type,
      parent_id: channel.id,
      message_count: 2,
    },
  });
  const threadMessages = [
    { ...rawMessage(2), id: snowflake(52), channel_id: threadOne.id, content: 'newer thread reply' },
    { ...rawMessage(1), id: snowflake(51), channel_id: threadOne.id, content: 'older thread reply' },
  ];
  const archivedMessages = [
    { ...rawMessage(3), id: snowflake(61), channel_id: threadTwo.id, content: 'archived reply' },
  ];
  const forbidden = new DiscordApiError('API_FORBIDDEN', 'private archived threads forbidden', { status: 403 });
  const { client } = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [threadOne.id]: threadMessages,
      [threadTwo.id]: archivedMessages,
    },
    activeThreads: [threadOne, threadOne],
    archivedPublicThreads: [threadTwo],
    privateArchivedError: forbidden,
  });

  const bundle = await crawlChannel(client, crawlOptions(outputDir, { includeThreads: true }));

  assert.equal(bundle.threads.length, 2);
  const firstThread = bundle.threads.find((thread) => thread.id === threadOne.id);
  assert.ok(firstThread !== undefined);
  assert.equal(firstThread.parentMessageId, parent.id);
  assert.deepEqual(firstThread.messages.map((message) => message.id), [snowflake(51), snowflake(52)]);
  assert.equal(firstThread.messages[0]?.content, 'older thread reply');
  const secondThread = bundle.threads.find((thread) => thread.id === threadTwo.id);
  assert.equal(secondThread?.messages.length, 1);
});

test('resume with --no-threads omits threads from export without deleting checkpointed thread state', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'checkpoint-thread',
    type: 11,
    parentId: channel.id,
  };
  const parent = rawMessage(1, {
    thread: {
      id: thread.id,
      name: thread.name,
      type: thread.type,
      parent_id: channel.id,
    },
  });
  const threadMessage = {
    ...rawMessage(2),
    id: snowflake(52),
    channel_id: thread.id,
  };

  const first = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [threadMessage],
    },
    activeThreads: [thread],
  });
  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, { includeThreads: true }));
  assert.equal(firstBundle.threads.length, 1);

  const second = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [threadMessage],
    },
    activeThreads: [thread],
  });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    includeThreads: false,
    resume: true,
  }));

  assert.equal(resumed.threads.length, 0);
  const checkpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ id?: string; messages?: unknown[] }>;
  };
  assert.equal(checkpoint.threads?.length, 1);
  assert.equal(checkpoint.threads?.[0]?.id, thread.id);
  assert.equal(checkpoint.threads?.[0]?.messages?.length, 1);
});

test('checkpoint resume continues older history without duplicating messages or storing credentials', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 10 }, (_, index) => rawMessage(index + 1));
  const first = mockClient({ messagesByChannel: { [channel.id]: messages } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, { limit: 5 }));
  assert.deepEqual(firstBundle.messages.map((message) => message.id), [6, 7, 8, 9, 10].map(snowflake));

  const checkpointText = await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8');
  assert.equal(checkpointText.includes('Authorization'), false);
  assert.equal(checkpointText.includes('X-Super-Properties'), false);
  assert.equal(checkpointText.includes('Cookie'), false);
  const checkpoint = JSON.parse(checkpointText) as { channelId?: string; oldestMessageId?: string; newestMessageId?: string };
  assert.equal(checkpoint.channelId, channel.id);
  assert.equal(checkpoint.oldestMessageId, snowflake(6));
  assert.equal(checkpoint.newestMessageId, snowflake(10));

  const second = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    resume: true,
  }));

  assert.deepEqual(resumed.messages.map((message) => message.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(snowflake));
  assert.equal(new Set(resumed.messages.map((message) => message.id)).size, 10);
});
