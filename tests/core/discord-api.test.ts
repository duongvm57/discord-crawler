import assert from 'node:assert/strict';
import test from 'node:test';
import { DiscordApiError } from '../../src/shared/errors.ts';
import type { RawApiResponse } from '../../src/shared/types.ts';
import { CdpDiscordApiClient, type ApiRequestExecutor } from '../../src/core/discord-api.ts';

type QueueEntry = RawApiResponse<unknown> | Error;

class FakeExecutor implements ApiRequestExecutor {
  readonly paths: string[] = [];
  closed = false;
  readonly entries: QueueEntry[];

  constructor(entries: QueueEntry[]) {
    this.entries = entries;
  }

  async executeApi<T>(path: string): Promise<RawApiResponse<T>> {
    this.paths.push(path);
    const entry = this.entries.shift();
    if (entry === undefined) {
      throw new Error(`No fake API response for ${path}`);
    }
    if (entry instanceof Error) {
      throw entry;
    }
    return entry as RawApiResponse<T>;
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

function response(status: number, body: unknown, headers: Record<string, string> = {}): RawApiResponse<unknown> {
  return { status, headers, body };
}

function clientFor(entries: QueueEntry[], sleeps: number[] = [], maxRetries = 3) {
  const executor = new FakeExecutor(entries);
  const client = new CdpDiscordApiClient(executor, {
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    maxRetries,
  });
  return { client, executor };
}

function guild(id: string, name = `Guild ${id}`) {
  return { id, name, icon: null };
}

function thread(id: string, archiveTimestamp: string) {
  return {
    id,
    guild_id: 'guild-1',
    name: `Thread ${id}`,
    type: 11,
    parent_id: 'parent-1',
    owner_id: 'owner-1',
    message_count: 7,
    thread_metadata: {
      archived: true,
      archive_timestamp: archiveTimestamp,
    },
  };
}

function rawMessage(id: string) {
  return {
    id,
    channel_id: 'channel-1',
    author: {
      id: 'user-1',
      username: 'alice',
      global_name: 'Alice',
    },
    content: `message ${id}`,
    timestamp: '2025-01-01T00:00:00.000Z',
    edited_timestamp: null,
    type: 0,
    reactions: [{ emoji: { name: 'x' }, count: 1 }],
    referenced_message: {
      id: 'parent-message',
      channel_id: 'channel-1',
      author: {
        id: 'user-2',
        username: 'bob',
      },
      content: 'parent',
      timestamp: '2024-12-31T23:00:00.000Z',
      type: 0,
      reactions: [{ emoji: { name: 'y' }, count: 2 }],
    },
  };
}

test('listGuilds map guild và gom pagination bằng after', async () => {
  const firstPage = Array.from({ length: 200 }, (_value, index) => guild(String(index + 1)));
  const secondPage = [guild('201')];
  const { client, executor } = clientFor([
    response(200, firstPage),
    response(200, secondPage),
  ]);

  const guilds = await client.listGuilds();
  assert.equal(guilds.length, 201);
  assert.deepEqual(guilds[0], { id: '1', name: 'Guild 1', icon: null });
  assert.equal(executor.paths[0], '/api/v9/users/@me/guilds?limit=200');
  assert.equal(executor.paths[1], '/api/v9/users/@me/guilds?limit=200&after=200');
});

test('listGuildChannels map snake_case sang camelCase', async () => {
  const { client, executor } = clientFor([
    response(200, [{
      id: 'channel/1',
      guild_id: 'guild/1',
      name: 'general',
      type: 0,
      parent_id: null,
      topic: 'topic',
    }]),
  ]);

  const channels = await client.listGuildChannels('guild/1');
  assert.deepEqual(channels, [{
    id: 'channel/1',
    guildId: 'guild/1',
    name: 'general',
    type: 0,
    parentId: null,
    topic: 'topic',
  }]);
  assert.equal(executor.paths[0], '/api/v9/guilds/guild%2F1/channels');
});

test('listDmChannels tạo tên DM rõ ràng từ recipients', async () => {
  const { client } = clientFor([
    response(200, [{
      id: 'dm-1',
      type: 1,
      recipients: [{ id: 'u1', username: 'alice', global_name: 'Alice A' }],
    }, {
      id: 'dm-2',
      type: 3,
      recipients: [{ id: 'u2', username: 'bob' }, { id: 'u3', username: 'carol' }],
    }]),
  ]);

  const channels = await client.listDmChannels();
  assert.equal(channels[0]?.name, 'Alice A');
  assert.equal(channels[1]?.name, 'bob, carol');
  assert.equal(channels[0]?.guildId, undefined);
});

test('listActiveGuildThreads unwrap threads và map metadata', async () => {
  const { client, executor } = clientFor([
    response(200, { threads: [thread('thread-1', '2025-01-02T00:00:00.000Z')] }),
  ]);

  const threads = await client.listActiveGuildThreads('guild-1');
  assert.equal(executor.paths[0], '/api/v9/guilds/guild-1/threads/active');
  assert.equal(threads.length, 1);
  assert.equal(threads[0]?.parentId, 'parent-1');
  assert.equal(threads[0]?.ownerId, 'owner-1');
  assert.equal(threads[0]?.messageCount, 7);
  assert.equal(threads[0]?.archived, true);
  assert.equal(threads[0]?.archiveTimestamp, '2025-01-02T00:00:00.000Z');
});

test('listArchivedThreads pagination bằng archive_timestamp và hỗ trợ private', async () => {
  const { client, executor } = clientFor([
    response(200, {
      threads: [thread('thread-1', '2025-01-02T00:00:00.000Z')],
      has_more: true,
    }),
    response(200, {
      threads: [thread('thread-2', '2025-01-01T00:00:00.000Z')],
      has_more: false,
    }),
  ]);

  const threads = await client.listArchivedThreads('channel-1', 'private');
  assert.deepEqual(threads.map((entry) => entry.id), ['thread-1', 'thread-2']);
  assert.equal(executor.paths[0], '/api/v9/channels/channel-1/threads/archived/private?limit=100');
  assert.equal(executor.paths[1]?.startsWith('/api/v9/channels/channel-1/threads/archived/private?limit=100&before='), true);
  assert.equal(decodeURIComponent(executor.paths[1] ?? '').includes('2025-01-02T00:00:00.000Z'), true);
});

test('listArchivedThreads dừng an toàn khi server lặp cùng trang', async () => {
  const repeated = response(200, {
    threads: [thread('thread-1', '2025-01-02T00:00:00.000Z')],
    has_more: true,
  });
  const { client, executor } = clientFor([repeated, repeated, repeated]);

  const threads = await client.listArchivedThreads('channel-1');
  assert.equal(threads.length, 1);
  assert.equal(executor.paths.length, 2);
});

test('listArchivedThreads crawl đủ hơn 100 trang khi cursor vẫn tiến', async () => {
  const pageCount = 120;
  const timestampFor = (index: number) => new Date(Date.UTC(2025, 0, 10, 0, 0, 0) - index * 1_000).toISOString();
  const entries = Array.from({ length: pageCount }, (_value, index) => response(200, {
    threads: [thread(`thread-${index + 1}`, timestampFor(index))],
    has_more: index < pageCount - 1,
  }));
  const { client, executor } = clientFor(entries);

  const threads = await client.listArchivedThreads('channel-1');

  assert.equal(threads.length, pageCount);
  assert.equal(new Set(threads.map((entry) => entry.id)).size, pageCount);
  assert.equal(executor.paths.length, pageCount);
  assert.equal(executor.paths[0], '/api/v9/channels/channel-1/threads/archived/public?limit=100');
  assert.equal(executor.paths[pageCount - 1]?.includes('before='), true);
});

test('listArchivedThreads dừng an toàn khi cursor mới không tiến dù vẫn có thread mới', async () => {
  const staleTimestamp = '2025-01-02T00:00:00.000Z';
  const { client, executor } = clientFor([
    response(200, {
      threads: [thread('thread-1', staleTimestamp)],
      has_more: true,
    }),
    response(200, {
      threads: [thread('thread-2', staleTimestamp)],
      has_more: true,
    }),
    response(200, {
      threads: [thread('thread-3', '2025-01-01T00:00:00.000Z')],
      has_more: true,
    }),
  ]);

  const threads = await client.listArchivedThreads('channel-1');

  assert.deepEqual(threads.map((entry) => entry.id), ['thread-1', 'thread-2']);
  assert.equal(executor.paths.length, 2);
});

test('listArchivedThreads dừng an toàn khi server xoay vòng cursor đã đi qua', async () => {
  const { client, executor } = clientFor([
    response(200, {
      threads: [thread('thread-1', '2025-01-03T00:00:00.000Z')],
      has_more: true,
    }),
    response(200, {
      threads: [thread('thread-2', '2025-01-02T00:00:00.000Z')],
      has_more: true,
    }),
    response(200, {
      threads: [thread('thread-3', '2025-01-03T00:00:00.000Z')],
      has_more: true,
    }),
  ]);

  const threads = await client.listArchivedThreads('channel-1');

  assert.deepEqual(threads.map((entry) => entry.id), ['thread-1', 'thread-2', 'thread-3']);
  assert.equal(executor.paths.length, 3);
});

test('fetchMessages clamp limit, encode query params và strip reactions đệ quy', async () => {
  const { client, executor } = clientFor([
    response(200, [rawMessage('m1')]),
  ]);

  const messages = await client.fetchMessages('channel/1', {
    limit: 250,
    before: 'b 1',
    after: 'a/1',
    around: 'around',
  });

  assert.equal(messages.length, 1);
  const firstMessage = messages[0];
  assert.notEqual(firstMessage, undefined);
  if (firstMessage !== undefined) {
    assert.equal('reactions' in firstMessage, false);
    const referenced = firstMessage.referenced_message;
    assert.notEqual(referenced, undefined);
    assert.notEqual(referenced, null);
    if (referenced !== undefined && referenced !== null) {
      assert.equal('reactions' in referenced, false);
    }
  }
  const path = executor.paths[0] ?? '';
  assert.equal(path.startsWith('/api/v9/channels/channel%2F1/messages?'), true);
  assert.equal(path.includes('limit=100'), true);
  assert.equal(path.includes('before=b+1'), true);
  assert.equal(path.includes('after=a%2F1'), true);
  assert.equal(path.includes('around=around'), true);
});

test('fetchMessages clamp limit tối thiểu về 1', async () => {
  const { client, executor } = clientFor([response(200, [])]);
  await client.fetchMessages('channel-1', { limit: 0 });
  assert.equal(executor.paths[0]?.includes('limit=1'), true);
});

test('429 đọc retry_after từ body và retry thành công', async () => {
  const sleeps: number[] = [];
  const { client } = clientFor([
    response(429, { retry_after: 0.01 }),
    response(200, []),
  ], sleeps);

  await client.listDmChannels();
  assert.deepEqual(sleeps, [10]);
});

test('429 đọc retry-after header khi body không có retry_after', async () => {
  const sleeps: number[] = [];
  const { client } = clientFor([
    response(429, {}, { 'retry-after': '0.02' }),
    response(200, []),
  ], sleeps);

  await client.listDmChannels();
  assert.deepEqual(sleeps, [20]);
});

test('429 vượt retry limit ném API_RATE_LIMITED kèm status và retryAfterMs', async () => {
  const sleeps: number[] = [];
  const { client } = clientFor([
    response(429, { retry_after: 0.01 }),
    response(429, { retry_after: 0.02 }),
  ], sleeps, 1);

  const error = await client.listDmChannels().catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_RATE_LIMITED');
  assert.equal((error as DiscordApiError).status, 429);
  assert.equal((error as DiscordApiError).retryAfterMs, 20);
  assert.deepEqual(sleeps, [10]);
});

test('5xx retry exponential backoff rồi thành công', async () => {
  const sleeps: number[] = [];
  const { client } = clientFor([
    response(500, {}),
    response(503, {}),
    response(200, []),
  ], sleeps);

  await client.listDmChannels();
  assert.deepEqual(sleeps, [500, 1_000]);
});

test('mọi 5xx gồm 501, 520 và 522 đều retry rồi thành công', async () => {
  for (const status of [501, 520, 522]) {
    const sleeps: number[] = [];
    const { client, executor } = clientFor([
      response(status, {}),
      response(200, []),
    ], sleeps);

    await client.listDmChannels();

    assert.deepEqual(sleeps, [500]);
    assert.equal(executor.paths.length, 2);
  }
});

test('5xx ngoài whitelist cũ vượt retry limit ném API_HTTP_ERROR kèm status', async () => {
  const sleeps: number[] = [];
  const { client, executor } = clientFor([
    response(520, {}),
    response(520, {}),
  ], sleeps, 1);

  const error = await client.listDmChannels().catch((caught: unknown) => caught);

  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_HTTP_ERROR');
  assert.equal((error as DiscordApiError).status, 520);
  assert.deepEqual(sleeps, [500]);
  assert.equal(executor.paths.length, 2);
});

test('5xx vượt retry limit ném API_HTTP_ERROR kèm status', async () => {
  const sleeps: number[] = [];
  const { client } = clientFor([
    response(502, {}),
    response(502, {}),
  ], sleeps, 1);

  const error = await client.listDmChannels().catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_HTTP_ERROR');
  assert.equal((error as DiscordApiError).status, 502);
  assert.deepEqual(sleeps, [500]);
});

test('401 và 403 ném API_FORBIDDEN ngay không retry', async () => {
  for (const status of [401, 403]) {
    const sleeps: number[] = [];
    const { client, executor } = clientFor([response(status, {})], sleeps);
    const error = await client.listDmChannels().catch((caught: unknown) => caught);
    assert.equal(error instanceof DiscordApiError, true);
    assert.equal((error as DiscordApiError).code, 'API_FORBIDDEN');
    assert.equal((error as DiscordApiError).status, status);
    assert.deepEqual(sleeps, []);
    assert.equal(executor.paths.length, 1);
  }
});

test('4xx khác ném API_HTTP_ERROR không retry', async () => {
  const sleeps: number[] = [];
  const { client, executor } = clientFor([response(404, {})], sleeps);
  const error = await client.listDmChannels().catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_HTTP_ERROR');
  assert.equal((error as DiscordApiError).status, 404);
  assert.deepEqual(sleeps, []);
  assert.equal(executor.paths.length, 1);
});

test('payload không đúng contract ném lỗi rõ ràng', async () => {
  const { client } = clientFor([response(200, { invalid: true })]);
  const error = await client.listDmChannels().catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).message.includes('payload'), true);
});

test('close đóng executor và request sau close báo lỗi', async () => {
  const { client, executor } = clientFor([]);
  await client.close();
  assert.equal(executor.closed, true);
  const error = await client.listDmChannels().catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
});
