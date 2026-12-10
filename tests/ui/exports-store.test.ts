import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CrawlExportBundle } from '../../src/shared/types.ts';
import {
  ExportStoreError,
  isValidExportId,
  listExports,
  readExportBundle,
  readExportMedia,
  sanitizeOutputName,
  sniffImageContentType,
} from '../../src/ui/exports-store.ts';

function bundle(exportedAt: string, messageCount = 1): CrawlExportBundle {
  return {
    exportedAt,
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

async function tempDirectory(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'discord-crawler-ui-store-'));
}

async function writeExport(outRoot: string, id: string, exportedAt: string): Promise<void> {
  const directory = path.join(outRoot, id);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'messages.json'), JSON.stringify(bundle(exportedAt, 2)), 'utf8');
  await writeFile(path.join(directory, 'messages.md'), '# export\n', 'utf8');
  await writeFile(path.join(directory, '.checkpoint.json'), '{"secret":"not exposed"}\n', 'utf8');
}

test('exports store lists only valid exports newest first and exposes checkpoint as a boolean', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  await writeExport(outRoot, 'older', '2024-01-01T00:00:00.000Z');
  await writeExport(outRoot, 'newer', '2024-01-03T00:00:00.000Z');
  await mkdir(path.join(outRoot, 'broken'), { recursive: true });
  await writeFile(path.join(outRoot, 'broken', 'messages.json'), '{broken', 'utf8');
  await writeFile(path.join(outRoot, 'plain-file'), 'not a directory', 'utf8');

  const exports = await listExports(outRoot);

  assert.deepEqual(exports.map((entry) => entry.id), ['newer', 'older']);
  assert.equal(exports[0]?.messageCount, 2);
  assert.equal(exports[0]?.threadCount, 0);
  assert.equal(exports[0]?.hasMarkdown, true);
  assert.equal(exports[0]?.hasJson, true);
  assert.equal(exports[0]?.hasCheckpoint, true);
  assert.equal(JSON.stringify(exports).includes('not exposed'), false);
});

test('exports store reads a validated bundle and rejects invalid export ids', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  await writeExport(outRoot, 'valid', '2024-01-02T00:00:00.000Z');

  const result = await readExportBundle(outRoot, 'valid');

  assert.equal(result.id, 'valid');
  assert.equal(result.bundle.channel.name, 'general');
  assert.equal(result.hasMarkdown, true);
  assert.equal(isValidExportId('valid-name_123'), true);
  for (const invalid of ['', '.hidden', '..', 'a/b', 'a\\b', 'a..b', 'bad\0id']) {
    assert.equal(isValidExportId(invalid), false);
    await assert.rejects(readExportBundle(outRoot, invalid), (error) => error instanceof ExportStoreError && error.code === 'INVALID_EXPORT_ID');
  }
});

test('exports store refuses export directory symlinks escaping outRoot', async (t) => {
  const root = await tempDirectory();
  t.after(async () => rm(root, { recursive: true, force: true }));
  const outRoot = path.join(root, 'output');
  const outside = path.join(root, 'outside');
  await mkdir(outRoot, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(path.join(outside, 'messages.json'), JSON.stringify(bundle('2024-01-02T00:00:00.000Z')), 'utf8');
  await symlink(outside, path.join(outRoot, 'linked'), 'dir');

  await assert.rejects(
    readExportBundle(outRoot, 'linked'),
    (error) => error instanceof ExportStoreError && error.code === 'INVALID_EXPORT_ID',
  );
  assert.deepEqual(await listExports(outRoot), []);
});

test('media reader detects extensionless PNG JPEG GIF and WEBP magic bytes', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  await writeExport(outRoot, 'media-export', '2024-01-02T00:00:00.000Z');
  const mediaDir = path.join(outRoot, 'media-export', 'media');
  await mkdir(mediaDir, { recursive: true });
  const fixtures = [
    ['image-no-extension', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('png')]), 'image/png'],
    ['jpeg-no-extension', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('jpeg')]), 'image/jpeg'],
    ['gif-no-extension', Buffer.concat([Buffer.from('GIF89a'), Buffer.from('x')]), 'image/gif'],
    ['webp-no-extension', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from('x')]), 'image/webp'],
  ] as const;
  for (const [filename, contents] of fixtures) {
    await writeFile(path.join(mediaDir, filename), contents);
  }

  for (const [filename, , contentType] of fixtures) {
    const media = await readExportMedia(outRoot, 'media-export', filename);
    assert.equal(media.contentType, contentType);
    assert.equal(media.isSafeRasterImage, true);
  }
  assert.equal(sniffImageContentType(Buffer.from('plain text')), undefined);
});

test('media reader refuses a symlinked media directory escaping the export', async (t) => {
  const root = await tempDirectory();
  t.after(async () => rm(root, { recursive: true, force: true }));
  const outRoot = path.join(root, 'output');
  const outsideMedia = path.join(root, 'outside-media');
  await mkdir(outRoot, { recursive: true });
  await writeExport(outRoot, 'media-export', '2024-01-02T00:00:00.000Z');
  await mkdir(outsideMedia, { recursive: true });
  await writeFile(path.join(outsideMedia, 'secret.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'utf8');
  await symlink(outsideMedia, path.join(outRoot, 'media-export', 'media'), 'dir');

  await assert.rejects(
    readExportMedia(outRoot, 'media-export', 'secret.png'),
    (error) => error instanceof ExportStoreError && error.code === 'INVALID_MEDIA_FILENAME',
  );
});

test('media reader prefers extension MIME, marks SVG unsafe, and rejects traversal', async (t) => {
  const outRoot = await tempDirectory();
  t.after(async () => rm(outRoot, { recursive: true, force: true }));
  await writeExport(outRoot, 'media-export', '2024-01-02T00:00:00.000Z');
  const mediaDir = path.join(outRoot, 'media-export', 'media');
  await mkdir(mediaDir, { recursive: true });
  await writeFile(path.join(mediaDir, 'evil.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  await writeFile(path.join(mediaDir, 'fake.txt'), Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'utf8');

  const svg = await readExportMedia(outRoot, 'media-export', 'evil.svg');
  assert.equal(svg.contentType, 'image/svg+xml');
  assert.equal(svg.isSafeRasterImage, false);
  const text = await readExportMedia(outRoot, 'media-export', 'fake.txt');
  assert.equal(text.contentType, 'text/plain');

  for (const filename of ['../messages.json', '..', 'nested/file.png', 'nested\\file.png', 'bad\0name']) {
    await assert.rejects(
      readExportMedia(outRoot, 'media-export', filename),
      (error) => error instanceof ExportStoreError && error.code === 'INVALID_MEDIA_FILENAME',
    );
  }
});

test('sanitizeOutputName strips traversal and unsafe characters while keeping safe Unicode', () => {
  assert.equal(sanitizeOutputName('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeOutputName('  kênh nghiên cứu / chính  '), 'kênh-nghiên-cứu-chính');
  assert.equal(sanitizeOutputName('..'), 'export');
  assert.equal(sanitizeOutputName('a/b\\c:d*e?f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j');
  assert.equal(sanitizeOutputName('release..candidate'), 'release-candidate');
  assert.equal(isValidExportId(sanitizeOutputName('release..candidate')), true);
  assert.equal(sanitizeOutputName('NUL'), 'NUL-export');
  assert.equal(Array.from(sanitizeOutputName(`${'x'.repeat(120)}`)).length, 80);
});
