import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiscordApiError } from '../../src/shared/errors.ts';
import type {
  CrawlExportBundle,
  CrawlOptions,
  CreateClientOptions,
  DiscordApiClient,
  DiscordRawMessage,
  DiscordThread,
  DoctorOptions,
  FetchMessagesParams,
} from '../../src/shared/types.ts';
import { runCli } from '../../src/cli/index.ts';

function capture(): {
  stdout: () => string;
  stderr: () => string;
  writeStdout: (text: string) => void;
  writeStderr: (text: string) => void;
} {
  let stdout = '';
  let stderr = '';
  return {
    stdout: () => stdout,
    stderr: () => stderr,
    writeStdout: (text) => {
      stdout += text;
    },
    writeStderr: (text) => {
      stderr += text;
    },
  };
}

function mockClient(overrides: Partial<DiscordApiClient> = {}): {
  client: DiscordApiClient;
  closed: () => boolean;
} {
  let closed = false;
  return {
    closed: () => closed,
    client: {
      listGuilds: overrides.listGuilds ?? (async () => [{ id: '100000000000000001', name: 'Product Team' }]),
      listGuildChannels: overrides.listGuildChannels ?? (async () => [
        { id: '100000000000000010', name: 'general', type: 0 },
        { id: '100000000000000011', name: 'random', type: 0 },
      ]),
      listDmChannels: overrides.listDmChannels ?? (async () => []),
      listActiveGuildThreads: overrides.listActiveGuildThreads ?? (async (): Promise<DiscordThread[]> => [
        { id: '100000000000000101', name: 'active-thread', type: 11, parentId: '100000000000000010' },
      ]),
      listArchivedThreads: overrides.listArchivedThreads ?? (async (): Promise<DiscordThread[]> => []),
      fetchMessages: overrides.fetchMessages ?? (async (_channelId: string, _params?: FetchMessagesParams): Promise<DiscordRawMessage[]> => []),
      close: async () => {
        closed = true;
      },
    },
  };
}

function emptyBundle(outputDir: string): CrawlExportBundle {
  return {
    exportedAt: '2024-01-02T00:00:00.000Z',
    guild: { id: '100000000000000001', name: 'Product Team' },
    channel: { id: '100000000000000010', name: 'general', topic: null },
    messageCount: 0,
    mediaDownloaded: 0,
    mediaFailed: 0,
    messages: [],
    threads: [],
  };
}

test('CLI --help prints commands and exits successfully', async () => {
  const io = capture();
  await runCli(['node', 'discord-crawler', '--help'], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
  });

  assert.equal(process.exitCode, 0);
  assert.match(io.stdout(), /discord-crawler/);
  assert.match(io.stdout(), /doctor/);
  assert.match(io.stdout(), /guilds/);
  assert.match(io.stdout(), /channels/);
  assert.match(io.stdout(), /crawl/);
  assert.match(io.stdout(), /ui/);
  assert.equal(io.stderr(), '');
});

test('CLI doctor forwards CDP options and prints JSON report', async () => {
  const io = capture();
  const seenOptions: DoctorOptions[] = [];
  await runCli([
    'node',
    'discord-crawler',
    'doctor',
    '--cdp-host',
    '192.168.1.10',
    '--cdp-port',
    '41830',
    '--restart',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    runDoctor: async (options) => {
      seenOptions.push(options ?? {});
      return {
        ok: true,
        host: options?.host ?? '127.0.0.1',
        port: options?.port ?? 41829,
        cdpReachable: true,
        targetFound: true,
        authCaptured: true,
        restarted: options?.restart === true,
        message: 'healthy',
      };
    },
  });

  assert.equal(process.exitCode, 0);
  assert.deepEqual(seenOptions, [{ host: '192.168.1.10', port: 41830, restart: true }]);
  const report = JSON.parse(io.stdout()) as { ok?: boolean; host?: string; port?: number };
  assert.equal(report.ok, true);
  assert.equal(report.host, '192.168.1.10');
  assert.equal(report.port, 41830);
});

test('CLI guilds lists guilds, forwards client options, and closes client', async () => {
  const io = capture();
  const fixture = mockClient();
  const seenClientOptions: Array<CreateClientOptions | undefined> = [];
  await runCli([
    'node',
    'discord-crawler',
    'guilds',
    '--cdp-host',
    '10.0.0.2',
    '--cdp-port',
    '41830',
    '--restart-discord',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async (options) => {
      seenClientOptions.push(options);
      return fixture.client;
    },
  });

  assert.equal(process.exitCode, 0);
  assert.deepEqual(seenClientOptions, [{ host: '10.0.0.2', port: 41830, restartDiscord: true }]);
  assert.deepEqual(JSON.parse(io.stdout()), [{ id: '100000000000000001', name: 'Product Team' }]);
  assert.equal(fixture.closed(), true);
});

test('CLI channels resolves guild names and includes threads when requested', async () => {
  const io = capture();
  const fixture = mockClient();
  await runCli([
    'node',
    'discord-crawler',
    'channels',
    '--guild',
    'product team',
    '--threads',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
  });

  const rows = JSON.parse(io.stdout()) as Array<{ id: string; kind: string; name: string }>;
  assert.equal(process.exitCode, 0);
  assert.ok(rows.some((row) => row.kind === 'channel' && row.name === 'general'));
  assert.ok(rows.some((row) => row.kind === 'thread' && row.name === 'active-thread'));
  assert.equal(fixture.closed(), true);
});

test('CLI channels tolerates forbidden archived thread listing', async () => {
  const io = capture();
  const fixture = mockClient({
    listArchivedThreads: async (): Promise<DiscordThread[]> => {
      throw new DiscordApiError('API_FORBIDDEN', 'archived threads forbidden', { status: 403 });
    },
  });

  await runCli([
    'node',
    'discord-crawler',
    'channels',
    '--guild',
    'product team',
    '--threads',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
  });

  const rows = JSON.parse(io.stdout()) as Array<{ kind: string; name: string }>;
  assert.equal(process.exitCode, 0);
  assert.ok(rows.some((row) => row.kind === 'channel' && row.name === 'general'));
  assert.ok(rows.some((row) => row.kind === 'thread' && row.name === 'active-thread'));
  assert.equal(io.stderr(), '');
});

test('CLI channels tolerates active threads 403 and skips archived scans for unsupported channel types', async () => {
  const io = capture();
  const archivedThread: DiscordThread = {
    id: '100000000000000102',
    name: 'archived-thread',
    type: 11,
    parentId: '100000000000000010',
  };
  const archivedCalls: Array<{ channelId: string; kind: 'public' | 'private' }> = [];
  const fixture = mockClient({
    listGuildChannels: async () => [
      { id: '100000000000000010', name: 'general', type: 0 },
      { id: '100000000000000011', name: 'announcements', type: 5 },
      { id: '100000000000000012', name: 'category', type: 4 },
      { id: '100000000000000013', name: 'voice', type: 2 },
      { id: '100000000000000014', name: 'forum', type: 15 },
      { id: '100000000000000015', name: 'media', type: 16 },
    ],
    listActiveGuildThreads: async (): Promise<DiscordThread[]> => {
      throw new DiscordApiError('API_FORBIDDEN', 'active threads forbidden', { status: 403 });
    },
    listArchivedThreads: async (channelId, kind = 'public'): Promise<DiscordThread[]> => {
      archivedCalls.push({ channelId, kind });
      if (channelId === '100000000000000010' && kind === 'public') {
        return [archivedThread];
      }
      throw new DiscordApiError('API_HTTP_ERROR', 'archived threads unavailable', { status: 404 });
    },
  });

  await runCli([
    'node',
    'discord-crawler',
    'channels',
    '--guild',
    'product team',
    '--threads',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
  });

  const rows = JSON.parse(io.stdout()) as Array<{ kind: string; name: string }>;
  assert.equal(process.exitCode, 0);
  assert.ok(rows.some((row) => row.kind === 'channel' && row.name === 'general'));
  assert.ok(rows.some((row) => row.kind === 'thread' && row.name === 'archived-thread'));
  for (const unsupportedId of ['100000000000000012', '100000000000000013']) {
    assert.equal(archivedCalls.some((call) => call.channelId === unsupportedId), false);
  }
  for (const supportedId of ['100000000000000010', '100000000000000011', '100000000000000014', '100000000000000015']) {
    assert.equal(archivedCalls.filter((call) => call.channelId === supportedId).length, 2);
  }
  assert.equal(io.stderr(), '');
});

test('CLI channels does not swallow active threads 401', async () => {
  const io = capture();
  const fixture = mockClient({
    listActiveGuildThreads: async (): Promise<DiscordThread[]> => {
      throw new DiscordApiError('API_FORBIDDEN', 'Discord trả về 401 Unauthorized', { status: 401 });
    },
  });

  await runCli([
    'node',
    'discord-crawler',
    'channels',
    '--guild',
    'product team',
    '--threads',
    '--json',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
  });

  assert.equal(process.exitCode, 1);
  assert.equal(io.stdout(), '');
  assert.match(io.stderr(), /401 Unauthorized/u);
});

test('CLI crawl builds crawl options, writes requested exports, and closes client', async (t) => {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'discord-crawler-cli-'));
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const io = capture();
  const fixture = mockClient();
  const seenCrawlOptions: CrawlOptions[] = [];

  await runCli([
    'node',
    'discord-crawler',
    'crawl',
    '--guild',
    'Product Team',
    '--channel',
    '#general',
    '--out',
    outputDir,
    '--format',
    'both',
    '--media',
    'none',
    '--no-threads',
    '--limit',
    '25',
    '--after',
    '2024-01-01T00:00:00.000Z',
    '--before',
    '100000000000000999',
    '--resume',
    '--media-concurrency',
    '3',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
    crawlChannel: async (_client, options) => {
      seenCrawlOptions.push(options);
      return emptyBundle(outputDir);
    },
  });

  assert.equal(process.exitCode, 0);
  assert.equal(seenCrawlOptions.length, 1);
  assert.deepEqual(seenCrawlOptions[0], {
    guild: 'Product Team',
    channel: '#general',
    outputDir,
    format: 'both',
    media: 'none',
    includeThreads: false,
    limit: 25,
    after: '2024-01-01T00:00:00.000Z',
    before: '100000000000000999',
    resume: true,
    mediaConcurrency: 3,
  });
  assert.equal(fixture.closed(), true);
  assert.match(await readFile(path.join(outputDir, 'messages.json'), 'utf8'), /"messageCount": 0/);
  assert.match(await readFile(path.join(outputDir, 'messages.md'), 'utf8'), /Discord Conversation Export/);
  assert.match(io.stdout(), /Crawled 0 channel messages and 0 threads/);
});

test('CLI redacts sensitive error text and sets a failing exit code', async (t) => {
  t.after(() => {
    process.exitCode = 0;
  });
  const io = capture();
  const token = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
  await runCli(['node', 'discord-crawler', 'guilds'], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => {
      throw new Error(`Authorization: Bearer ${token}`);
    },
  });

  assert.equal(process.exitCode, 1);
  assert.equal(io.stderr().includes(token), false);
  assert.match(io.stderr(), /\[REDACTED\]/);
});


test('CLI ui parses options, starts injected server, prints URL, and opens browser best-effort', async () => {
  const io = capture();
  const seenOptions: unknown[] = [];
  const openedUrls: string[] = [];
  let closeCalls = 0;
  const handle = {
    host: '127.0.0.1',
    port: 41831,
    url: 'http://127.0.0.1:41831',
    close: async () => {
      closeCalls += 1;
    },
  };
  const fixture = mockClient();

  await runCli([
    'node',
    'discord-crawler',
    'ui',
    '--port',
    '41831',
    '--out-root',
    'ui-output',
    '--cdp-host',
    '10.0.0.5',
    '--cdp-port',
    '41830',
  ], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    createClient: async () => fixture.client,
    startUiServer: async (options) => {
      seenOptions.push(options);
      return handle;
    },
    openBrowser: (url) => {
      openedUrls.push(url);
    },
  });

  assert.equal(process.exitCode, 0);
  assert.equal(seenOptions.length, 1);
  const options = seenOptions[0] as {
    port?: number;
    outRoot?: string;
    cdpHost?: string;
    cdpPort?: number;
    createClient?: unknown;
  };
  assert.equal(options.port, 41831);
  assert.equal(options.outRoot, 'ui-output');
  assert.equal(options.cdpHost, '10.0.0.5');
  assert.equal(options.cdpPort, 41830);
  assert.equal(typeof options.createClient, 'function');
  assert.match(io.stdout(), /Discord Crawler UI listening at http:\/\/127\.0\.0\.1:41831/);
  assert.deepEqual(openedUrls, ['http://127.0.0.1:41831']);
  assert.equal(io.stderr(), '');
  await handle.close();
  assert.equal(closeCalls, 1);
});

test('CLI ui honors --no-open and browser opener failures do not crash the server command', async () => {
  const io = capture();
  let openCalls = 0;
  let closeCalls = 0;
  const handle = {
    host: '127.0.0.1',
    port: 41832,
    url: 'http://127.0.0.1:41832',
    close: async () => {
      closeCalls += 1;
    },
  };

  await runCli(['node', 'discord-crawler', 'ui', '--port', '41832', '--no-open'], {
    stdout: io.writeStdout,
    stderr: io.writeStderr,
    startUiServer: async () => handle,
    openBrowser: () => {
      openCalls += 1;
    },
  });

  assert.equal(process.exitCode, 0);
  assert.equal(openCalls, 0);
  assert.match(io.stdout(), /http:\/\/127\.0\.0\.1:41832/);
  await handle.close();
  assert.equal(closeCalls, 1);

  const secondIo = capture();
  let secondCloseCalls = 0;
  const secondHandle = {
    host: '127.0.0.1',
    port: 41833,
    url: 'http://127.0.0.1:41833',
    close: async () => {
      secondCloseCalls += 1;
    },
  };
  await runCli(['node', 'discord-crawler', 'ui', '--port', '41833'], {
    stdout: secondIo.writeStdout,
    stderr: secondIo.writeStderr,
    startUiServer: async () => secondHandle,
    openBrowser: async () => {
      throw new Error('browser missing');
    },
  });

  assert.equal(process.exitCode, 0);
  assert.match(secondIo.stdout(), /http:\/\/127\.0\.0\.1:41833/);
  assert.equal(secondIo.stderr(), '');
  await secondHandle.close();
  assert.equal(secondCloseCalls, 1);
});
