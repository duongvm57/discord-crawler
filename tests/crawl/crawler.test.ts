import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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
import { compareSnowflakes, resolveTimeBoundary, snowflakeFromUnixMilliseconds, DISCORD_EPOCH_MS } from '../../src/crawl/snowflake.ts';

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
  activeThreadsError?: unknown;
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
      listActiveGuildThreads: async () => {
        if (input.activeThreadsError !== undefined) {
          throw input.activeThreadsError;
        }
        return input.activeThreads ?? [];
      },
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

  const result = await fetchMessageWindow(fixture.client, channel.id, {}, async () => {
    batches += 1;
  });

  assert.equal(calls, 2);
  assert.equal(batches, 1);
  assert.equal(result.messages.length, 100);
  assert.equal(result.exhausted, false);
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

  const expectedBoundary = (((BigInt(Date.parse('2024-01-01T00:03:00.000Z')) - DISCORD_EPOCH_MS) << 22n) | ((1n << 22n) - 1n)).toString();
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

test('crawler tolerates active threads 403 and still crawls archived plus message-created threads', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messageCreatedThread: DiscordThread = {
    id: '100000000000000101',
    name: 'message-created-thread',
    type: 11,
    parentId: channel.id,
  };
  const archivedThread: DiscordThread = {
    id: '100000000000000102',
    name: 'archived-thread',
    type: 11,
    parentId: channel.id,
    archived: true,
  };
  const parent = rawMessage(1, {
    thread: {
      id: messageCreatedThread.id,
      name: messageCreatedThread.name,
      type: messageCreatedThread.type,
      parent_id: channel.id,
      message_count: 1,
    },
  });
  const { client } = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [messageCreatedThread.id]: [{ ...rawMessage(2), id: snowflake(51), channel_id: messageCreatedThread.id }],
      [archivedThread.id]: [{ ...rawMessage(3), id: snowflake(61), channel_id: archivedThread.id }],
    },
    activeThreadsError: new DiscordApiError('API_FORBIDDEN', 'active threads forbidden', { status: 403 }),
    archivedPublicThreads: [archivedThread],
  });

  const bundle = await crawlChannel(client, crawlOptions(outputDir, { includeThreads: true }));

  assert.equal(bundle.threads.length, 2);
  const created = bundle.threads.find((thread) => thread.id === messageCreatedThread.id);
  assert.equal(created?.parentMessageId, parent.id);
  assert.equal(created?.messages.length, 1);
  const archived = bundle.threads.find((thread) => thread.id === archivedThread.id);
  assert.equal(archived?.messages.length, 1);
});

test('crawler does not swallow active threads 401', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const unauthorized = new DiscordApiError('API_FORBIDDEN', 'Discord trả về 401 Unauthorized', { status: 401 });
  const { client } = mockClient({
    messagesByChannel: { [channel.id]: [rawMessage(1)] },
    activeThreadsError: unauthorized,
  });

  await assert.rejects(
    crawlChannel(client, crawlOptions(outputDir, { includeThreads: true })),
    (error) => {
      assert.equal(error, unauthorized);
      return true;
    },
  );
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

test('resume preserves resolved user and channel mentions when no new messages arrive', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const mentionMessage = {
    ...rawMessage(1),
    author: { id: '99', username: 'bob', global_name: 'Bob' },
    content: `hello <@42> in <#${channel.id}>`,
    mentions: [{ id: '42', username: 'alice.a', global_name: 'Alice A' }],
  };
  const first = mockClient({ messagesByChannel: { [channel.id]: [mentionMessage] } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir));
  assert.equal(firstBundle.messages[0]?.content, `hello @Alice A in #${channel.name}`);

  const checkpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    messages: Array<{ content: string }>;
    resolvedUsers?: Record<string, string>;
    resolvedChannels?: Record<string, string>;
  };
  assert.equal(checkpoint.resolvedUsers?.['42'], 'Alice A');
  assert.equal(checkpoint.resolvedChannels?.[channel.id], channel.name);
  checkpoint.messages[0]!.content = `hello <@42> in <#${channel.id}>`;
  await writeFile(path.join(outputDir, '.checkpoint.json'), JSON.stringify(checkpoint), 'utf8');

  const second = mockClient({ messagesByChannel: { [channel.id]: [mentionMessage] } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, { resume: true }));
  assert.equal(resumed.messages.length, 1);
  assert.equal(resumed.messages[0]?.content, `hello @Alice A in #${channel.name}`);
});

test('resume polls newer replies in completed threads without backfilling them again', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'completed-thread',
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
  const firstReply = {
    ...rawMessage(2),
    id: snowflake(51),
    channel_id: thread.id,
    content: 't1',
  };
  const secondReply = {
    ...rawMessage(3),
    id: snowflake(52),
    channel_id: thread.id,
    content: 't2',
  };
  const first = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [firstReply],
    },
    activeThreads: [thread],
  });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, { includeThreads: true }));
  assert.deepEqual(firstBundle.threads[0]?.messages.map((message) => message.content), ['t1']);
  const firstCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    completedThreads?: string[];
  };
  assert.deepEqual(firstCheckpoint.completedThreads, [thread.id]);

  const second = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [firstReply, secondReply],
    },
    activeThreads: [thread],
  });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    includeThreads: true,
    resume: true,
  }));

  assert.deepEqual(resumed.threads[0]?.messages.map((message) => message.content), ['t1', 't2']);
  const threadParams = second.fetchCalls
    .filter((call) => call.channelId === thread.id)
    .map((call) => call.params);
  assert.equal(threadParams.some((params) => params?.before === firstReply.id), false);
  assert.deepEqual(threadParams, [{ limit: 100, after: firstReply.id }]);
  const resumedCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ id?: string; completed?: boolean; messages?: Array<{ content?: string }> }>;
  };
  const checkpointThread = resumedCheckpoint.threads?.find((entry) => entry.id === thread.id);
  assert.equal(checkpointThread?.completed, true);
  assert.deepEqual(checkpointThread?.messages?.map((message) => message.content), ['t1', 't2']);
});

test('completed thread forward resume honors upper bounds and remaining limit', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'bounded-completed-thread',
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
  const replies = [2, 3, 4, 5].map((index) => ({
    ...rawMessage(index),
    id: snowflake(50 + index),
    channel_id: thread.id,
    content: `t${index - 1}`,
  }));
  const [firstReply] = replies;
  assert.ok(firstReply !== undefined);
  const first = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [firstReply],
    },
    activeThreads: [thread],
  });
  await crawlChannel(first.client, crawlOptions(outputDir, { includeThreads: true }));

  const second = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: replies,
    },
    activeThreads: [thread],
  });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    includeThreads: true,
    resume: true,
    after: snowflake(50),
    before: snowflake(55),
    limit: 2,
  }));

  assert.deepEqual(resumed.threads[0]?.messages.map((message) => message.content), ['t1', 't2']);
  const threadCall = second.fetchCalls.find((call) => call.channelId === thread.id);
  assert.equal(threadCall?.params?.after, firstReply.id);
  assert.equal(threadCall?.params?.limit, 1);
  const checkpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ id?: string; completed?: boolean }>;
  };
  assert.equal(checkpoint.threads?.find((entry) => entry.id === thread.id)?.completed, true);
});

test('thread interrupted by limit stays incomplete and resume backfills older history', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'limited-thread',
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
  const older = { ...rawMessage(2), id: snowflake(51), channel_id: thread.id, content: 'older' };
  const newer = { ...rawMessage(3), id: snowflake(52), channel_id: thread.id, content: 'newer' };
  const first = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [older, newer],
    },
    activeThreads: [thread],
  });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    includeThreads: true,
    limit: 1,
  }));
  assert.deepEqual(firstBundle.threads[0]?.messages.map((message) => message.content), ['newer']);
  const firstCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ completed?: boolean }>;
    completedThreads?: string[];
  };
  assert.equal(firstCheckpoint.threads?.[0]?.completed, false);
  assert.deepEqual(firstCheckpoint.completedThreads, []);

  const second = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [older, newer],
    },
    activeThreads: [thread],
  });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    includeThreads: true,
    resume: true,
  }));

  assert.deepEqual(resumed.threads[0]?.messages.map((message) => message.content), ['older', 'newer']);
  const secondCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ completed?: boolean }>;
  };
  assert.equal(secondCheckpoint.threads?.[0]?.completed, true);
});

test('bounded thread resume only completes after backward backfill is exhausted', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'bounded-backfill-thread',
    type: 11,
    parentId: channel.id,
  };
  const reply = (index: number): DiscordRawMessage => ({
    ...rawMessage(index),
    id: snowflake(index),
    channel_id: thread.id,
    content: `t${index}`,
  });
  const initialReplies = [51, 52, 53, 54].map(reply);
  const first = mockClient({
    messagesByChannel: {
      [channel.id]: [],
      [thread.id]: initialReplies,
    },
    activeThreads: [thread],
  });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    includeThreads: true,
    after: snowflake(50),
    before: snowflake(60),
    limit: 1,
  }));
  assert.deepEqual(firstBundle.threads[0]?.messages.map((message) => message.content), ['t54']);

  const second = mockClient({
    messagesByChannel: {
      [channel.id]: [],
      [thread.id]: initialReplies,
    },
    activeThreads: [thread],
  });
  const secondBundle = await crawlChannel(second.client, crawlOptions(outputDir, {
    includeThreads: true,
    after: snowflake(50),
    before: snowflake(60),
    limit: 2,
    resume: true,
  }));
  assert.deepEqual(secondBundle.threads[0]?.messages.map((message) => message.content), ['t53', 't54']);
  const secondCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ completed?: boolean }>;
  };
  assert.equal(secondCheckpoint.threads?.[0]?.completed, false);
  const secondThreadParams = second.fetchCalls
    .filter((call) => call.channelId === thread.id)
    .map((call) => call.params);
  assert.deepEqual(secondThreadParams, [{ limit: 1, before: snowflake(54) }]);

  const third = mockClient({
    messagesByChannel: {
      [channel.id]: [],
      [thread.id]: [...initialReplies, reply(55)],
    },
    activeThreads: [thread],
  });
  const thirdBundle = await crawlChannel(third.client, crawlOptions(outputDir, {
    includeThreads: true,
    after: snowflake(50),
    before: snowflake(60),
    limit: 10,
    resume: true,
  }));
  assert.deepEqual(
    thirdBundle.threads[0]?.messages.map((message) => message.content),
    ['t51', 't52', 't53', 't54', 't55'],
  );
  const thirdThreadParams = third.fetchCalls
    .filter((call) => call.channelId === thread.id)
    .map((call) => call.params);
  assert.deepEqual(thirdThreadParams, [
    { limit: 8, before: snowflake(53) },
    { limit: 6, after: snowflake(54) },
  ]);
  const thirdCheckpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    threads?: Array<{ completed?: boolean }>;
  };
  assert.equal(thirdCheckpoint.threads?.[0]?.completed, true);
});

test('resume with after window and increased limit continues forward without counting checkpointed messages', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 5 }, (_, index) => ({
    ...rawMessage(index + 1),
    content: `m${index + 1}`,
  }));
  const first = mockClient({ messagesByChannel: { [channel.id]: messages } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    after: snowflake(1),
    limit: 2,
  }));
  assert.deepEqual(firstBundle.messages.map((message) => message.content), ['m2', 'm3']);

  const second = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    after: snowflake(1),
    limit: 4,
    resume: true,
  }));

  assert.deepEqual(resumed.messages.map((message) => message.content), ['m2', 'm3', 'm4', 'm5']);
  assert.equal(second.fetchCalls[0]?.params?.after, snowflake(3));
});

test('resume with before window and increased limit continues backward without counting checkpointed messages', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 5 }, (_, index) => ({
    ...rawMessage(index + 1),
    content: `m${index + 1}`,
  }));
  const first = mockClient({ messagesByChannel: { [channel.id]: messages } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    before: snowflake(6),
    limit: 2,
  }));
  assert.deepEqual(firstBundle.messages.map((message) => message.content), ['m4', 'm5']);

  const second = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    before: snowflake(6),
    limit: 4,
    resume: true,
  }));

  assert.deepEqual(resumed.messages.map((message) => message.content), ['m2', 'm3', 'm4', 'm5']);
  assert.equal(second.fetchCalls[0]?.params?.before, snowflake(4));
});

test('crawl of a DM with includeThreads skips guild thread listing endpoints entirely', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const dmChannel: DiscordChannel = { id: '100000000000000020', name: 'dm-with-alice', type: 1 };
  const dmMessage = { ...rawMessage(1), channel_id: dmChannel.id, content: 'dm message' };
  const fixture = mockClient({ messagesByChannel: { [dmChannel.id]: [dmMessage] } });
  let activeThreadCalls = 0;
  let archivedThreadCalls = 0;
  fixture.client.listDmChannels = async () => [dmChannel];
  fixture.client.listActiveGuildThreads = async (): Promise<DiscordThread[]> => {
    activeThreadCalls += 1;
    return [];
  };
  fixture.client.listArchivedThreads = async (): Promise<DiscordThread[]> => {
    archivedThreadCalls += 1;
    throw new DiscordApiError('API_FORBIDDEN', 'archived threads forbidden', { status: 403 });
  };
  const options = crawlOptions(outputDir, {
    channel: dmChannel.name,
    includeThreads: true,
  });
  delete options.guild;

  const bundle = await crawlChannel(fixture.client, options);

  assert.equal(bundle.messageCount, 1);
  assert.equal(bundle.messages[0]?.content, 'dm message');
  assert.equal(activeThreadCalls, 0);
  assert.equal(archivedThreadCalls, 0);
});

test('crawl tolerates forbidden public and private archived thread listing on guild channels', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = mockClient({ messagesByChannel: { [channel.id]: [rawMessage(1)] } });
  const archivedKinds: Array<'public' | 'private'> = [];
  fixture.client.listArchivedThreads = async (
    _channelId: string,
    kind: 'public' | 'private' = 'public',
  ): Promise<DiscordThread[]> => {
    archivedKinds.push(kind);
    throw new DiscordApiError('API_FORBIDDEN', 'archived threads forbidden', { status: 403 });
  };

  const bundle = await crawlChannel(fixture.client, crawlOptions(outputDir, { includeThreads: true }));

  assert.equal(bundle.messageCount, 1);
  assert.deepEqual(archivedKinds, ['public', 'private']);
});

test('time boundaries reject pre-epoch dates and short numeric strings', () => {
  assert.throws(() => resolveTimeBoundary('123'), /17 to 22 digits/);
  assert.throws(() => resolveTimeBoundary('1969-12-31T23:59:59.999Z'), /Discord epoch/);
  assert.throws(() => resolveTimeBoundary('2014-12-31T23:59:59.999Z'), /Discord epoch/);
  assert.throws(() => snowflakeFromUnixMilliseconds(Date.parse('1969-12-31T23:59:59.999Z')), /Discord epoch/);

  const iso = '2024-01-01T00:00:00.000Z';
  const low = (BigInt(Date.parse(iso)) - DISCORD_EPOCH_MS) << 22n;
  assert.equal(resolveTimeBoundary(iso, 'before'), low.toString());
  assert.equal(resolveTimeBoundary(iso, 'after'), (low | ((1n << 22n) - 1n)).toString());
  assert.equal(compareSnowflakes('4194303', '100000000000000000') < 0, true);
});

test('ISO after and before exclude messages in the same boundary millisecond', async (t) => {
  const exactMs = Date.parse('2024-01-01T00:00:00.000Z');
  const messageAt = (milliseconds: number, content: string): DiscordRawMessage => ({
    ...rawMessage(1),
    id: (BigInt(snowflakeFromUnixMilliseconds(milliseconds)) + 1n).toString(),
    timestamp: new Date(milliseconds).toISOString(),
    content,
  });
  const iso = '2024-01-01T00:00:00.000Z';

  const afterDir = await tempDirectory();
  t.after(async () => rm(afterDir, { recursive: true, force: true }));
  const afterFixture = mockClient({
    messagesByChannel: {
      [channel.id]: [
        messageAt(exactMs, 'exact millisecond'),
        messageAt(exactMs + 1, 'next millisecond'),
      ],
    },
  });
  const afterBundle = await crawlChannel(afterFixture.client, crawlOptions(afterDir, { after: iso }));
  assert.deepEqual(afterBundle.messages.map((message) => message.content), ['next millisecond']);

  const beforeDir = await tempDirectory();
  t.after(async () => rm(beforeDir, { recursive: true, force: true }));
  const beforeFixture = mockClient({
    messagesByChannel: {
      [channel.id]: [
        messageAt(exactMs - 1, 'previous millisecond'),
        messageAt(exactMs, 'exact millisecond'),
        messageAt(exactMs + 1, 'next millisecond'),
      ],
    },
  });
  const beforeBundle = await crawlChannel(beforeFixture.client, crawlOptions(beforeDir, { before: iso }));
  assert.deepEqual(beforeBundle.messages.map((message) => message.content), ['previous millisecond']);
});

test('resume with mixed after-before window and increased limit continues backward inside the same window', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 6 }, (_, index) => ({
    ...rawMessage(index + 1),
    content: `m${index + 1}`,
  }));
  const first = mockClient({ messagesByChannel: { [channel.id]: messages } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    after: snowflake(1),
    before: snowflake(6),
    limit: 2,
  }));
  assert.deepEqual(firstBundle.messages.map((message) => message.content), ['m4', 'm5']);

  const second = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    after: snowflake(1),
    before: snowflake(6),
    limit: 4,
    resume: true,
  }));

  assert.deepEqual(resumed.messages.map((message) => message.content), ['m2', 'm3', 'm4', 'm5']);
  assert.equal(second.fetchCalls[0]?.params?.before, snowflake(4));
  assert.equal(second.fetchCalls[0]?.params?.after, undefined);
});

test('resume inside a closed after-before window polls newer messages without refetching the checkpointed range', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const checkpointedMessages = Array.from({ length: 10 }, (_, index) => ({
    ...rawMessage(index + 1),
    content: `day ${index + 1}`,
  }));
  const first = mockClient({ messagesByChannel: { [channel.id]: checkpointedMessages } });

  await crawlChannel(first.client, crawlOptions(outputDir, {
    after: snowflake(0),
    before: snowflake(20),
  }));

  const lateMessage = { ...rawMessage(12), content: 'day 12' };
  const second = mockClient({
    messagesByChannel: { [channel.id]: [...checkpointedMessages, lateMessage] },
  });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    after: snowflake(0),
    before: snowflake(20),
    resume: true,
  }));

  assert.deepEqual(
    resumed.messages.map((message) => message.content),
    [...Array.from({ length: 10 }, (_, index) => `day ${index + 1}`), 'day 12'],
  );
  const mainParams = second.fetchCalls
    .filter((call) => call.channelId === channel.id)
    .map((call) => call.params);
  assert.deepEqual(mainParams, [
    { limit: 100, before: snowflake(1) },
    { limit: 100, after: snowflake(10) },
  ]);
});

test('resume with an expanded earlier after backfills the older gap and polls newer messages without overlap', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const initiallyVisibleMessages = Array.from({ length: 30 }, (_, index) => ({
    ...rawMessage(index + 31),
    content: `m${index + 31}`,
  }));
  const first = mockClient({ messagesByChannel: { [channel.id]: initiallyVisibleMessages } });

  const firstBundle = await crawlChannel(first.client, crawlOptions(outputDir, {
    after: snowflake(30),
  }));
  assert.equal(firstBundle.messageCount, 30);

  const expandedMessages = Array.from({ length: 56 }, (_, index) => ({
    ...rawMessage(index + 10),
    content: `m${index + 10}`,
  }));
  const second = mockClient({ messagesByChannel: { [channel.id]: expandedMessages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, {
    after: snowflake(5),
    resume: true,
  }));

  assert.deepEqual(
    resumed.messages.map((message) => message.id),
    Array.from({ length: 56 }, (_, index) => snowflake(index + 10)),
  );
  const mainParams = second.fetchCalls
    .filter((call) => call.channelId === channel.id)
    .map((call) => call.params);
  assert.deepEqual(mainParams, [
    { limit: 100, after: snowflake(60) },
    { limit: 100, before: snowflake(31) },
  ]);
});

test('crawler emits resolving, channel, media, and thread progress updates', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const thread: DiscordThread = {
    id: '100000000000000101',
    name: 'progress-thread',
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
  const reply = {
    ...rawMessage(2),
    id: snowflake(51),
    channel_id: thread.id,
    content: 'thread reply',
  };
  const { client } = mockClient({
    messagesByChannel: {
      [channel.id]: [parent],
      [thread.id]: [reply],
    },
    activeThreads: [thread],
  });
  const events: Array<{
    phase: string;
    messageCount: number;
    threadCount: number;
    currentThreadName?: string;
    message: string;
  }> = [];

  const bundle = await crawlChannel(client, crawlOptions(outputDir, { includeThreads: true }), {
    onProgress: (event) => {
      events.push(event);
    },
  });

  assert.equal(bundle.messageCount, 1);
  assert.equal(bundle.threads.length, 1);
  assert.equal(events[0]?.phase, 'resolving');
  assert.equal(events[0]?.messageCount, 0);
  assert.equal(events.some((event) => event.phase === 'downloading_media'), true);
  assert.equal(events.some((event) => event.phase === 'crawling_channel' && event.messageCount === 1), true);
  const threadEvents = events.filter((event) => event.phase === 'crawling_threads');
  assert.equal(threadEvents.some((event) => event.currentThreadName === thread.name && event.message.startsWith('Crawling thread')), true);
  assert.equal(threadEvents.some((event) => event.currentThreadName === thread.name && event.message.startsWith('Finished thread')), true);
  assert.equal(threadEvents.at(-1)?.threadCount, 1);
});

test('aborting a crawl stops before the next batch and preserves a resumable checkpoint', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const messages = Array.from({ length: 105 }, (_, index) => rawMessage(index + 1));
  const first = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const controller = new AbortController();

  await assert.rejects(
    crawlChannel(first.client, crawlOptions(outputDir), {
      signal: controller.signal,
      onProgress: (event) => {
        if (event.phase === 'crawling_channel' && event.messageCount === 100) {
          controller.abort();
        }
      },
    }),
    (error) => error instanceof Error && error.name === 'AbortError',
  );

  const checkpoint = JSON.parse(await readFile(path.join(outputDir, '.checkpoint.json'), 'utf8')) as {
    messages?: Array<{ id: string }>;
  };
  assert.equal(checkpoint.messages?.length, 100);

  const second = mockClient({ messagesByChannel: { [channel.id]: messages } });
  const resumed = await crawlChannel(second.client, crawlOptions(outputDir, { resume: true }));
  assert.equal(resumed.messageCount, 105);
  assert.equal(new Set(resumed.messages.map((message) => message.id)).size, 105);
});
