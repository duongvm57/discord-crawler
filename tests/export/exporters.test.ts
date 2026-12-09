import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type {
  CrawlExportBundle,
  MediaAsset,
  NormalizedMessage,
} from '../../src/shared/types.ts';
import { writeJsonExport } from '../../src/export/json.ts';
import { slugify, threadMarkdownFilename, writeMarkdownExport } from '../../src/export/markdown.ts';

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-export-'));
}

function mediaAsset(overrides: Partial<MediaAsset> & Pick<MediaAsset, 'filename' | 'originalUrl' | 'status'>): MediaAsset {
  return {
    id: overrides.id ?? `asset-${overrides.filename}`,
    source: overrides.source ?? 'attachment',
    originalUrl: overrides.originalUrl,
    filename: overrides.filename,
    contentType: overrides.contentType,
    isImage: overrides.isImage ?? false,
    status: overrides.status,
    localPath: overrides.localPath,
    bytes: overrides.bytes,
    error: overrides.error,
  };
}

function message(overrides: Partial<NormalizedMessage> & Pick<NormalizedMessage, 'id' | 'timestamp'>): NormalizedMessage {
  return {
    id: overrides.id,
    channelId: overrides.channelId ?? '100000000000000010',
    timestamp: overrides.timestamp,
    editedTimestamp: overrides.editedTimestamp,
    author: overrides.author ?? { id: '42', username: 'alice', displayName: 'Alice', bot: false },
    content: overrides.content ?? '',
    rawContent: overrides.rawContent ?? overrides.content ?? '',
    replyTo: overrides.replyTo,
    threadId: overrides.threadId,
    threadName: overrides.threadName,
    media: overrides.media ?? [],
    embeds: overrides.embeds ?? [],
    forwards: overrides.forwards ?? [],
  };
}

function bundleFixture(): CrawlExportBundle {
  const first = message({
    id: '100000000000000001',
    timestamp: '2024-01-01T00:00:00.000Z',
    content: 'hello @Bob in #general',
    media: [
      mediaAsset({
        filename: 'photo.png',
        originalUrl: 'https://cdn.example/photo.png',
        status: 'downloaded',
        isImage: true,
        localPath: 'media/100000000000000001_0_photo.png',
        bytes: 10,
      }),
      mediaAsset({
        filename: 'notes.txt',
        originalUrl: 'https://cdn.example/notes.txt',
        status: 'downloaded',
        isImage: false,
        localPath: 'media/100000000000000001_1_notes.txt',
        bytes: 12,
      }),
      mediaAsset({
        filename: 'missing.png',
        originalUrl: 'https://cdn.example/missing.png',
        status: 'failed',
        isImage: true,
        error: 'HTTP 404',
      }),
    ],
    embeds: [{
      title: 'Article',
      description: 'Embed description',
      url: 'https://example.com/article',
      authorName: 'Writer',
      fields: [{ name: 'Score', value: '10' }],
    }],
    threadId: '100000000000000101',
    threadName: 'release-thread',
  });
  const second = message({
    id: '100000000000000002',
    timestamp: '2024-01-01T00:01:00.000Z',
    content: 'reply text',
    replyTo: {
      messageId: first.id,
      channelId: first.channelId,
      authorId: '42',
      authorName: 'Alice',
      excerpt: 'hello @Bob in #general',
      available: true,
    },
    forwards: [{
      content: 'forwarded content',
      timestamp: '2024-01-01T00:00:30.000Z',
      media: [],
      embeds: [{ title: 'Forwarded embed' }],
    }],
  });
  const deletedReply = message({
    id: '100000000000000003',
    timestamp: '2024-01-01T00:02:00.000Z',
    content: 'reply to deleted',
    replyTo: {
      messageId: '100000000000000999',
      channelId: '100000000000000010',
      available: false,
    },
  });
  const threadMessage = message({
    id: '100000000000000004',
    channelId: '100000000000000101',
    timestamp: '2024-01-01T00:03:00.000Z',
    content: 'inside thread',
    media: [
      mediaAsset({
        filename: 'thread.png',
        originalUrl: 'https://cdn.example/thread.png',
        status: 'downloaded',
        isImage: true,
        localPath: 'media/100000000000000004_0_thread.png',
        bytes: 8,
      }),
    ],
  });

  return {
    exportedAt: '2024-01-02T00:00:00.000Z',
    guild: { id: '100000000000000001', name: 'Guild' },
    channel: { id: '100000000000000010', name: 'general', topic: 'Release coordination' },
    messageCount: 3,
    mediaDownloaded: 3,
    mediaFailed: 1,
    messages: [first, second, deletedReply],
    threads: [{
      id: '100000000000000101',
      name: 'release-thread',
      parentMessageId: first.id,
      messageCount: 1,
      messages: [threadMessage],
    }],
  };
}

test('JSON exporter writes a pretty CrawlExportBundle without reactions or secret fields', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const bundle = bundleFixture();

  const destination = await writeJsonExport(bundle, outputDir);
  const serialized = await readFile(destination, 'utf8');
  const parsed = JSON.parse(serialized) as CrawlExportBundle;

  assert.equal(destination, path.join(outputDir, 'messages.json'));
  assert.equal(serialized.startsWith('{\n  "exportedAt"'), true);
  assert.deepEqual(parsed, JSON.parse(JSON.stringify(bundle)));
  assert.equal(serialized.includes('reactions'), false);
  assert.equal(serialized.includes('Authorization'), false);
  assert.equal(serialized.includes('X-Super-Properties'), false);
});

test('Markdown exporter renders metadata, replies, embeds, forwards, media, and thread links', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const bundle = bundleFixture();

  const written = await writeMarkdownExport(bundle, outputDir);
  const mainMarkdown = await readFile(path.join(outputDir, 'messages.md'), 'utf8');
  const threadFilename = threadMarkdownFilename('100000000000000101', 'release-thread');
  const threadMarkdown = await readFile(path.join(outputDir, 'threads', threadFilename), 'utf8');

  assert.equal(written.length, 2);
  assert.match(mainMarkdown, /- Guild: \*\*Guild\*\* \(`100000000000000001`\)/);
  assert.match(mainMarkdown, /- Channel: \*\*#general\*\* \(`100000000000000010`\)/);
  assert.match(mainMarkdown, /- Topic: Release coordination/);
  assert.match(mainMarkdown, /- Messages: 3/);
  assert.match(mainMarkdown, /- Media downloaded: 3/);
  assert.match(mainMarkdown, /- Media failed: 1/);
  assert.ok(mainMarkdown.includes('### **Alice** (@alice) · 2024-01-01 00:00 · [#100000000000000001]'));
  assert.ok(mainMarkdown.includes('> ↩ Replying to **Alice** ([#100000000000000001]): "hello @Bob in \\#general"'));
  assert.ok(mainMarkdown.includes('> ↩ Replying to ([#100000000000000999]): [tin nhắn gốc đã bị xóa / không khả dụng]'));
  assert.ok(mainMarkdown.includes('**Embed**: [Article](https://example.com/article)'));
  assert.ok(mainMarkdown.includes('**Forwarded message** · 2024-01-01 00:00'));
  assert.ok(mainMarkdown.includes('![photo.png](media/100000000000000001_0_photo.png)'));
  assert.ok(mainMarkdown.includes('[notes.txt](media/100000000000000001_1_notes.txt)'));
  assert.ok(mainMarkdown.includes('Download failed: [missing.png](https://cdn.example/missing.png) — HTTP 404'));
  assert.ok(mainMarkdown.includes(`Thread: [release-thread (1 messages)](threads/${threadFilename})`));
  assert.equal(mainMarkdown.includes('reactions'), false);

  assert.match(threadMarkdown, /- Thread: \*\*release-thread\*\* \(`100000000000000101`\)/);
  assert.ok(threadMarkdown.includes('![thread.png](../media/100000000000000004_0_thread.png)'));
  assert.equal(threadMarkdown.includes('reactions'), false);
});

test('markdown slug generation is deterministic and filesystem-safe', () => {
  assert.equal(slugify('Release Thread!'), 'release-thread');
  assert.equal(slugify('    '), 'thread');
  assert.equal(threadMarkdownFilename('123', 'A/B Thread'), '123_a-b-thread.md');
});

test('Markdown exporter escapes user-controlled labels without breaking local media links', async (t) => {
  const outputDir = await tempDirectory();
  t.after(async () => rm(outputDir, { recursive: true, force: true }));
  const bundle = bundleFixture();
  const first = bundle.messages[0];
  const second = bundle.messages[1];
  const thread = bundle.threads[0];
  assert.ok(first !== undefined);
  assert.ok(second !== undefined);
  assert.ok(thread !== undefined);
  first.author = { ...first.author, displayName: 'Alice **admin**', username: 'alice**' };
  first.media[0] = {
    ...first.media[0]!,
    filename: 'x](https://evil.example).png',
  };
  first.media[1] = {
    ...first.media[1]!,
    localPath: 'media/file (final).txt',
  };
  first.media[2] = {
    ...first.media[2]!,
    originalUrl: 'https://cdn.example/missing (final).png',
  };
  first.embeds[0] = {
    ...first.embeds[0]!,
    title: 'Article [x](https://evil.example)',
    authorName: 'Writer **bold**\nadmin',
    fields: [{ name: 'Score **x**', value: '10' }],
  };
  second.replyTo = {
    ...second.replyTo!,
    authorName: 'Alice **admin**',
    excerpt: 'hello [you]\n#admin',
  };
  thread.name = 'release [thread] **beta**';
  if (bundle.guild !== undefined) {
    bundle.guild.name = 'Guild **admin**';
  }
  bundle.channel.topic = 'topic [x]\n#not-heading';

  await writeMarkdownExport(bundle, outputDir);
  const mainMarkdown = await readFile(path.join(outputDir, 'messages.md'), 'utf8');
  const threadFilename = threadMarkdownFilename(thread.id, thread.name);
  const threadMarkdown = await readFile(path.join(outputDir, 'threads', threadFilename), 'utf8');

  assert.ok(mainMarkdown.includes(String.raw`- Guild: **Guild \*\*admin\*\***`));
  assert.ok(mainMarkdown.includes(String.raw`- Topic: topic \[x\] \#not-heading`));
  assert.ok(mainMarkdown.includes(String.raw`### **Alice \*\*admin\*\*** (@alice\*\*)`));
  assert.ok(mainMarkdown.includes(String.raw`![x\]\(https://evil.example\).png](media/100000000000000001_0_photo.png)`));
  assert.ok(mainMarkdown.includes('[notes.txt](media/file%20%28final%29.txt)'));
  assert.ok(mainMarkdown.includes('[missing.png](https://cdn.example/missing%20%28final%29.png)'));
  assert.ok(mainMarkdown.includes(String.raw`**Embed**: [Article \[x\]\(https://evil.example\)](https://example.com/article)`));
  assert.ok(mainMarkdown.includes(String.raw`- Author: Writer \*\*bold\*\* admin`));
  assert.ok(mainMarkdown.includes(String.raw`- **Score \*\*x\*\***: 10`));
  assert.ok(mainMarkdown.includes(String.raw`> ↩ Replying to **Alice \*\*admin\*\*** ([#100000000000000001]): "hello \[you\] \#admin"`));
  assert.ok(mainMarkdown.includes(String.raw`Thread: [release \[thread\] \*\*beta\*\* (1 messages)](threads/${threadFilename})`));
  assert.ok(threadMarkdown.includes(String.raw`- Thread: **release \[thread\] \*\*beta\*\***`));
});
