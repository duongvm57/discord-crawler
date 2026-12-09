import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { NormalizedMessage } from '../../src/shared/types.ts';
import {
  loadCrawlCheckpoint,
  saveCrawlCheckpoint,
} from '../../src/crawl/checkpoint.ts';

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-checkpoint-'));
}

function normalizedMessage(id: string): NormalizedMessage {
  return {
    id,
    channelId: '100000000000000010',
    timestamp: '2024-01-01T00:00:00.000Z',
    author: { id: '42', username: 'alice', displayName: 'Alice', bot: false },
    content: 'hello',
    rawContent: 'hello',
    media: [],
    embeds: [],
    forwards: [],
  };
}

function checkpointInput(messages = [normalizedMessage('100000000000000100')]) {
  return {
    channelId: '100000000000000010',
    messages,
    threads: [],
    oldestMessageId: messages[0]?.id,
    newestMessageId: messages[0]?.id,
    completedThreads: [],
  };
}

test('checkpoint save/load round-trips valid state atomically without temp files', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));

  const saved = await saveCrawlCheckpoint(outputDir, checkpointInput());
  const loaded = await loadCrawlCheckpoint(outputDir, '100000000000000010');

  assert.equal(saved.version, 1);
  assert.equal(loaded?.channelId, '100000000000000010');
  assert.equal(loaded?.messages.length, 1);
  const entries = await readdir(outputDir);
  assert.deepEqual(entries, ['.checkpoint.json']);
});

test('checkpoint loader ignores corrupt JSON, invalid shapes, and channel mismatches', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const checkpointPath = path.join(outputDir, '.checkpoint.json');

  await writeFile(checkpointPath, '{not-json', 'utf8');
  assert.equal(await loadCrawlCheckpoint(outputDir, '100000000000000010'), undefined);

  await writeFile(checkpointPath, JSON.stringify({ version: 1, channelId: '100000000000000010' }), 'utf8');
  assert.equal(await loadCrawlCheckpoint(outputDir, '100000000000000010'), undefined);

  await saveCrawlCheckpoint(outputDir, checkpointInput());
  assert.equal(await loadCrawlCheckpoint(outputDir, '100000000000000999'), undefined);
});

test('checkpoint writer refuses sensitive credential-shaped keys', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const unsafe = {
    ...checkpointInput(),
    authorization: 'secret',
  };

  await assert.rejects(saveCrawlCheckpoint(outputDir, unsafe), /sensitive key/);
  await assert.rejects(readFile(path.join(outputDir, '.checkpoint.json'), 'utf8'));
});

test('checkpoint round-trips resolved user and channel mention maps', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));

  await saveCrawlCheckpoint(outputDir, {
    ...checkpointInput(),
    resolvedUsers: { '42': 'Alice A' },
    resolvedChannels: { '100000000000000010': 'general' },
  });
  const loaded = await loadCrawlCheckpoint(outputDir, '100000000000000010');

  assert.equal(loaded?.resolvedUsers?.['42'], 'Alice A');
  assert.equal(loaded?.resolvedChannels?.['100000000000000010'], 'general');
});

test('checkpoint loader rejects sensitive keys and invalid resolved mention maps', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const checkpointPath = path.join(outputDir, '.checkpoint.json');

  await saveCrawlCheckpoint(outputDir, checkpointInput());
  const valid = JSON.parse(await readFile(checkpointPath, 'utf8')) as Record<string, unknown>;
  await writeFile(checkpointPath, JSON.stringify({
    ...valid,
    resolvedUsers: { 'x-debug-token': 'secret' },
  }), 'utf8');
  assert.equal(await loadCrawlCheckpoint(outputDir, '100000000000000010'), undefined);

  await writeFile(checkpointPath, JSON.stringify({
    ...valid,
    resolvedChannels: { '100000000000000010': 42 },
  }), 'utf8');
  assert.equal(await loadCrawlCheckpoint(outputDir, '100000000000000010'), undefined);
});
