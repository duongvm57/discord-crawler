import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { MediaAsset, NormalizedMessage } from '../../src/shared/types.ts';
import {
  buildMediaFilename,
  downloadMediaForMessages,
  sanitizeFilename,
} from '../../src/media/downloader.ts';

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-media-'));
}

function asset(overrides: Partial<MediaAsset> & Pick<MediaAsset, 'originalUrl' | 'filename'>): MediaAsset {
  return {
    id: overrides.id ?? `asset-${overrides.filename}`,
    source: overrides.source ?? 'attachment',
    originalUrl: overrides.originalUrl,
    filename: overrides.filename,
    contentType: overrides.contentType,
    isImage: overrides.isImage ?? false,
    status: overrides.status ?? 'skipped',
  };
}

function messageWithMedia(media: MediaAsset[]): NormalizedMessage {
  return {
    id: '100000000000000100',
    channelId: '100000000000000001',
    timestamp: '2024-01-01T00:00:00.000Z',
    author: { id: '42', username: 'alice', displayName: 'Alice', bot: false },
    content: '',
    rawContent: '',
    media,
    embeds: [],
    forwards: [],
  };
}

async function startFixtureServer(): Promise<{
  server: Server;
  origin: string;
  counts: Map<string, number>;
}> {
  const counts = new Map<string, number>();
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const route = url.pathname;
    counts.set(route, (counts.get(route) ?? 0) + 1);
    const count = counts.get(route) ?? 0;

    if (route === '/retry.png' && count === 1) {
      response.writeHead(429, { 'retry-after': '0' });
      response.end('rate limited');
      return;
    }
    if (route === '/flaky.png' && count === 1) {
      response.writeHead(503);
      response.end('unavailable');
      return;
    }
    if (route === '/missing.png') {
      response.writeHead(404);
      response.end('missing');
      return;
    }
    if (route.startsWith('/')) {
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      response.end(Buffer.from(`contents:${route}`));
      return;
    }
    response.writeHead(400);
    response.end();
  });

  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', resolveListen);
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return {
    server,
    origin: `http://127.0.0.1:${address.port}`,
    counts,
  };
}

test('media downloader downloads files, retries 429/5xx, and sanitizes traversal filenames', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = await startFixtureServer();
  t.after(async () => new Promise<void>((resolveClose) => fixture.server.close(() => resolveClose())));

  const message = messageWithMedia([
    asset({
      originalUrl: `${fixture.origin}/retry.png`,
      filename: 'retry.png',
      isImage: true,
    }),
    asset({
      originalUrl: `${fixture.origin}/flaky.png`,
      filename: 'flaky.png',
      isImage: true,
    }),
    asset({
      originalUrl: `${fixture.origin}/evil.png`,
      filename: '../../evil.png',
      isImage: true,
    }),
  ]);

  await downloadMediaForMessages([message], {
    outputDir,
    mode: 'all',
    concurrency: 2,
  }, {
    sleep: async () => {},
  });

  assert.deepEqual(message.media.map((item) => item.status), ['downloaded', 'downloaded', 'downloaded']);
  assert.equal(fixture.counts.get('/retry.png'), 2);
  assert.equal(fixture.counts.get('/flaky.png'), 2);
  const filenames = await readdir(path.join(outputDir, 'media'));
  assert.equal(filenames.length, 3);
  assert.ok(filenames.every((filename) => !filename.includes('..') && !filename.includes('/') && !filename.includes('\\')));
  const evilName = buildMediaFilename(message.id, 2, '../../evil.png');
  assert.ok(filenames.includes(evilName));
  const contents = await readFile(path.join(outputDir, 'media', filenames[0] ?? ''));
  assert.match(contents.toString('utf8'), /^contents:\//);
});

test('media downloader marks 404 failed without breaking other downloads and does not retry it', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = await startFixtureServer();
  t.after(async () => new Promise<void>((resolveClose) => fixture.server.close(() => resolveClose())));

  const message = messageWithMedia([
    asset({ originalUrl: `${fixture.origin}/missing.png`, filename: 'missing.png', isImage: true }),
    asset({ originalUrl: `${fixture.origin}/good.png`, filename: 'good.png', isImage: true }),
  ]);

  await downloadMediaForMessages([message], { outputDir, mode: 'images' }, { sleep: async () => {} });

  assert.equal(message.media[0]?.status, 'failed');
  assert.match(message.media[0]?.error ?? '', /HTTP 404/);
  assert.equal(message.media[1]?.status, 'downloaded');
  assert.equal(fixture.counts.get('/missing.png'), 1);
  assert.equal(fixture.counts.get('/good.png'), 1);
});

test('media downloader honors numeric Retry-After delays for HTTP 429', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const message = messageWithMedia([
    asset({ originalUrl: 'https://cdn.example/rate-limited.png', filename: 'rate-limited.png', isImage: true }),
  ]);
  let requests = 0;
  const sleeps: number[] = [];

  await downloadMediaForMessages([message], { outputDir, mode: 'images' }, {
    fetch: async () => {
      requests += 1;
      if (requests === 1) {
        return {
          status: 429,
          headers: { get: (name: string) => name.toLowerCase() === 'retry-after' ? '2' : null },
          arrayBuffer: async () => new ArrayBuffer(0),
        };
      }
      return {
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () => new TextEncoder().encode('ok').buffer,
      };
    },
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds);
    },
  });

  assert.equal(requests, 2);
  assert.deepEqual(sleeps, [2000]);
  assert.equal(message.media[0]?.status, 'downloaded');
});

test('media modes none/images/all control requests and skipped statuses', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = await startFixtureServer();
  t.after(async () => new Promise<void>((resolveClose) => fixture.server.close(() => resolveClose())));

  const noneMessage = messageWithMedia([
    asset({ originalUrl: `${fixture.origin}/none.png`, filename: 'none.png', isImage: true }),
  ]);
  await downloadMediaForMessages([noneMessage], { outputDir, mode: 'none' }, { sleep: async () => {} });
  assert.equal(noneMessage.media[0]?.status, 'skipped');
  assert.equal(fixture.counts.get('/none.png'), undefined);

  const imagesMessage = messageWithMedia([
    asset({ originalUrl: `${fixture.origin}/image.png`, filename: 'image.png', isImage: true }),
    asset({ originalUrl: `${fixture.origin}/notes.txt`, filename: 'notes.txt', isImage: false }),
  ]);
  await downloadMediaForMessages([imagesMessage], { outputDir, mode: 'images' }, { sleep: async () => {} });
  assert.equal(imagesMessage.media[0]?.status, 'downloaded');
  assert.equal(imagesMessage.media[1]?.status, 'skipped');
  assert.equal(fixture.counts.get('/image.png'), 1);
  assert.equal(fixture.counts.get('/notes.txt'), undefined);

  const allMessage = messageWithMedia([
    asset({ originalUrl: `${fixture.origin}/notes.txt`, filename: 'notes.txt', isImage: false }),
  ]);
  await downloadMediaForMessages([allMessage], { outputDir, mode: 'all' }, { sleep: async () => {} });
  assert.equal(allMessage.media[0]?.status, 'downloaded');
  assert.equal(fixture.counts.get('/notes.txt'), 1);
});

test('media downloader caps parallel requests with the configured concurrency', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const message = messageWithMedia(Array.from({ length: 5 }, (_, index) => asset({
    originalUrl: `https://cdn.example/file-${index}.png`,
    filename: `file-${index}.png`,
    isImage: true,
  })));
  let active = 0;
  let maxActive = 0;

  await downloadMediaForMessages([message], { outputDir, mode: 'images', concurrency: 2 }, {
    fetch: async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
      active -= 1;
      return {
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(1),
      };
    },
  });

  assert.equal(maxActive, 2);
  assert.deepEqual(message.media.map((item) => item.status), Array.from({ length: 5 }, () => 'downloaded'));
});

test('media downloader reuses a non-empty existing file during resume', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const fixture = await startFixtureServer();
  t.after(async () => new Promise<void>((resolveClose) => fixture.server.close(() => resolveClose())));

  const filename = buildMediaFilename('100000000000000100', 0, 'cached.png');
  await mkdir(path.join(outputDir, 'media'), { recursive: true });
  await writeFile(path.join(outputDir, 'media', filename), Buffer.from('cached'));
  const message = messageWithMedia([
    asset({ originalUrl: `${fixture.origin}/cached.png`, filename: 'cached.png', isImage: true }),
  ]);

  await downloadMediaForMessages([message], { outputDir, mode: 'images' }, { sleep: async () => {} });

  assert.equal(message.media[0]?.status, 'downloaded');
  assert.equal(message.media[0]?.bytes, 6);
  assert.equal(message.media[0]?.localPath, `media/${filename}`);
  assert.equal(fixture.counts.get('/cached.png'), undefined);
  const result = await stat(path.join(outputDir, 'media', filename));
  assert.equal(result.size, 6);
});

test('filename sanitizer strips dangerous characters while preserving useful extensions', () => {
  assert.equal(sanitizeFilename('../../evil.png'), 'evil.png');
  assert.equal(sanitizeFilename('a\\b\\c.jpg'), 'a_b_c.jpg');
  assert.equal(sanitizeFilename('bad\u0000name.gif'), 'bad_name.gif');
  assert.equal(sanitizeFilename('...'), 'file');
  assert.equal(sanitizeFilename('archive.tar.gz'), 'archive.tar.gz');
});

test('media downloader applies a per-attempt timeout and marks stalled responses failed', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer((_request, _response) => {
    requests += 1;
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  });
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const message = messageWithMedia([
    asset({
      originalUrl: `http://127.0.0.1:${address.port}/stalled.png`,
      filename: 'stalled.png',
      isImage: true,
    }),
  ]);

  const startedAt = Date.now();
  await downloadMediaForMessages([message], {
    outputDir,
    mode: 'images',
    requestTimeoutMs: 50,
  });
  const elapsedMs = Date.now() - startedAt;

  assert.equal(message.media[0]?.status, 'failed');
  assert.match(message.media[0]?.error ?? '', /timed out after 50ms/);
  assert.equal(requests, 3);
  assert.equal(elapsedMs < 1000, true);
});
