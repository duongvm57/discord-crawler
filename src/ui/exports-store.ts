import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  CrawlExportBundle,
  ForwardedSnapshot,
  MediaAsset,
  NormalizedEmbed,
  NormalizedMessage,
  ReplyRef,
} from '../shared/types.ts';
import type { ExportSummary } from './types.ts';

export type ExportStoreErrorCode = 'INVALID_EXPORT_ID' | 'INVALID_MEDIA_FILENAME' | 'EXPORT_NOT_FOUND' | 'INVALID_EXPORT';

export class ExportStoreError extends Error {
  readonly code: ExportStoreErrorCode;

  constructor(code: ExportStoreErrorCode, message: string) {
    super(message);
    this.name = 'ExportStoreError';
    this.code = code;
  }
}

export interface ExportMediaFile {
  buffer: Buffer;
  contentType: string;
  isSafeRasterImage: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMediaAsset(value: unknown): value is MediaAsset {
  if (!isRecord(value)) {
    return false;
  }
  const validSource = value.source === 'attachment'
    || value.source === 'embed_image'
    || value.source === 'embed_thumbnail'
    || value.source === 'forward_attachment'
    || value.source === 'forward_embed';
  const validStatus = value.status === 'downloaded' || value.status === 'skipped' || value.status === 'failed';
  return validSource
    && validStatus
    && typeof value.id === 'string'
    && typeof value.originalUrl === 'string'
    && typeof value.filename === 'string'
    && typeof value.isImage === 'boolean'
    && (value.contentType === undefined || typeof value.contentType === 'string')
    && (value.localPath === undefined || typeof value.localPath === 'string')
    && (value.bytes === undefined || typeof value.bytes === 'number')
    && (value.error === undefined || typeof value.error === 'string');
}

function isNormalizedEmbed(value: unknown): value is NormalizedEmbed {
  if (!isRecord(value)) {
    return false;
  }
  return (value.title === undefined || typeof value.title === 'string')
    && (value.description === undefined || typeof value.description === 'string')
    && (value.url === undefined || typeof value.url === 'string')
    && (value.authorName === undefined || typeof value.authorName === 'string')
    && (value.fields === undefined || (
      Array.isArray(value.fields)
      && value.fields.every((field) => isRecord(field) && typeof field.name === 'string' && typeof field.value === 'string')
    ));
}

function isForwardedSnapshot(value: unknown): value is ForwardedSnapshot {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.content === 'string'
    && typeof value.timestamp === 'string'
    && Array.isArray(value.media)
    && value.media.every(isMediaAsset)
    && Array.isArray(value.embeds)
    && value.embeds.every(isNormalizedEmbed);
}

function isReplyRef(value: unknown): value is ReplyRef {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.messageId === 'string'
    && typeof value.available === 'boolean'
    && (value.channelId === undefined || typeof value.channelId === 'string')
    && (value.authorId === undefined || typeof value.authorId === 'string')
    && (value.authorName === undefined || typeof value.authorName === 'string')
    && (value.excerpt === undefined || typeof value.excerpt === 'string');
}

function isNormalizedMessage(value: unknown): value is NormalizedMessage {
  if (!isRecord(value) || !isRecord(value.author)) {
    return false;
  }
  return typeof value.id === 'string'
    && typeof value.channelId === 'string'
    && typeof value.timestamp === 'string'
    && typeof value.content === 'string'
    && typeof value.rawContent === 'string'
    && typeof value.author.id === 'string'
    && typeof value.author.username === 'string'
    && typeof value.author.displayName === 'string'
    && typeof value.author.bot === 'boolean'
    && (value.editedTimestamp === undefined || value.editedTimestamp === null || typeof value.editedTimestamp === 'string')
    && (value.replyTo === undefined || isReplyRef(value.replyTo))
    && (value.threadId === undefined || typeof value.threadId === 'string')
    && (value.threadName === undefined || typeof value.threadName === 'string')
    && Array.isArray(value.media)
    && value.media.every(isMediaAsset)
    && Array.isArray(value.embeds)
    && value.embeds.every(isNormalizedEmbed)
    && Array.isArray(value.forwards)
    && value.forwards.every(isForwardedSnapshot);
}

function isExportBundle(value: unknown): value is CrawlExportBundle {
  if (!isRecord(value) || !isRecord(value.channel)) {
    return false;
  }
  return typeof value.exportedAt === 'string'
    && (value.guild === undefined || (
      isRecord(value.guild)
      && typeof value.guild.id === 'string'
      && typeof value.guild.name === 'string'
    ))
    && typeof value.channel.id === 'string'
    && typeof value.channel.name === 'string'
    && (value.channel.topic === undefined || value.channel.topic === null || typeof value.channel.topic === 'string')
    && typeof value.messageCount === 'number'
    && typeof value.mediaDownloaded === 'number'
    && typeof value.mediaFailed === 'number'
    && Array.isArray(value.messages)
    && value.messages.every(isNormalizedMessage)
    && Array.isArray(value.threads)
    && value.threads.every((thread) => isRecord(thread)
      && typeof thread.id === 'string'
      && typeof thread.name === 'string'
      && (thread.parentMessageId === undefined || typeof thread.parentMessageId === 'string')
      && typeof thread.messageCount === 'number'
      && Array.isArray(thread.messages)
      && thread.messages.every(isNormalizedMessage));
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function isMissingPathError(error: unknown): boolean {
  return hasErrorCode(error, 'ENOENT') || hasErrorCode(error, 'ENOTDIR');
}

function pathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function exportDirectory(outRoot: string, exportId: string): string {
  return path.join(path.resolve(outRoot), exportId);
}

async function resolveExportDirectory(outRoot: string, exportId: string): Promise<string> {
  assertValidExportId(exportId);
  const root = path.resolve(outRoot);
  const candidate = exportDirectory(outRoot, exportId);
  let realRoot: string;
  let realCandidate: string;
  try {
    [realRoot, realCandidate] = await Promise.all([realpath(root), realpath(candidate)]);
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', `Export "${exportId}" was not found.`);
    }
    throw error;
  }
  if (!pathInside(realRoot, realCandidate)) {
    throw new ExportStoreError('INVALID_EXPORT_ID', 'Export directory escapes the export root.');
  }
  return realCandidate;
}

export function isValidExportId(exportId: string): boolean {
  return exportId !== ''
    && !exportId.startsWith('.')
    && !exportId.includes('/')
    && !exportId.includes('\\')
    && !exportId.includes('..')
    && !exportId.includes('\0');
}

function assertValidExportId(exportId: string): void {
  if (!isValidExportId(exportId)) {
    throw new ExportStoreError('INVALID_EXPORT_ID', 'Export ID must be a single safe path segment.');
  }
}

function isValidMediaFilename(filename: string): boolean {
  return filename !== ''
    && filename !== '.'
    && filename !== '..'
    && !filename.includes('/')
    && !filename.includes('\\')
    && !filename.includes('\0');
}

function assertValidMediaFilename(filename: string): void {
  if (!isValidMediaFilename(filename)) {
    throw new ExportStoreError('INVALID_MEDIA_FILENAME', 'Media filename must be a single safe path segment.');
  }
}

async function fileExists(filename: string): Promise<boolean> {
  try {
    const entry = await stat(filename);
    return entry.isFile();
  } catch {
    return false;
  }
}

async function readValidatedExport(outRoot: string, exportId: string): Promise<{
  directory: string;
  bundle: CrawlExportBundle;
}> {
  const directory = await resolveExportDirectory(outRoot, exportId);
  let serialized: string;
  try {
    serialized = await readFile(path.join(directory, 'messages.json'), 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', `Export "${exportId}" was not found.`);
    }
    throw error;
  }

  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!isExportBundle(parsed)) {
      throw new Error('invalid export shape');
    }
    return { directory, bundle: parsed };
  } catch (error) {
    if (error instanceof ExportStoreError) {
      throw error;
    }
    throw new ExportStoreError('INVALID_EXPORT', `Export "${exportId}" does not contain a valid messages.json file.`);
  }
}

function toSummary(id: string, bundle: CrawlExportBundle, flags: {
  hasMarkdown: boolean;
  hasJson: boolean;
  hasCheckpoint: boolean;
}): ExportSummary {
  const summary: ExportSummary = {
    id,
    exportedAt: bundle.exportedAt,
    channel: bundle.channel,
    messageCount: bundle.messageCount,
    threadCount: bundle.threads.length,
    mediaDownloaded: bundle.mediaDownloaded,
    mediaFailed: bundle.mediaFailed,
    hasMarkdown: flags.hasMarkdown,
    hasJson: flags.hasJson,
    hasCheckpoint: flags.hasCheckpoint,
  };
  if (bundle.guild !== undefined) {
    summary.guild = bundle.guild;
  }
  return summary;
}

async function summaryForExport(outRoot: string, id: string): Promise<ExportSummary | undefined> {
  try {
    const { directory, bundle } = await readValidatedExport(outRoot, id);
    return toSummary(id, bundle, {
      hasMarkdown: await fileExists(path.join(directory, 'messages.md')),
      hasJson: true,
      hasCheckpoint: await fileExists(path.join(directory, '.checkpoint.json')),
    });
  } catch {
    return undefined;
  }
}

export async function listExports(outRoot: string): Promise<ExportSummary[]> {
  let entries;
  try {
    entries = await readdir(path.resolve(outRoot), { withFileTypes: true });
  } catch (error) {
    if (isMissingPathError(error)) {
      return [];
    }
    throw error;
  }

  const summaries: ExportSummary[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isValidExportId(entry.name)) {
      continue;
    }
    const summary = await summaryForExport(outRoot, entry.name);
    if (summary !== undefined) {
      summaries.push(summary);
    }
  }

  return summaries.sort((left, right) => {
    const leftTime = Date.parse(left.exportedAt);
    const rightTime = Date.parse(right.exportedAt);
    if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    return right.exportedAt.localeCompare(left.exportedAt);
  });
}

export async function readExportBundle(outRoot: string, exportId: string): Promise<{
  id: string;
  bundle: CrawlExportBundle;
  hasMarkdown: boolean;
  hasJson: boolean;
}> {
  const { directory, bundle } = await readValidatedExport(outRoot, exportId);
  return {
    id: exportId,
    bundle,
    hasMarkdown: await fileExists(path.join(directory, 'messages.md')),
    hasJson: true,
  };
}

export async function readExportMarkdown(outRoot: string, exportId: string): Promise<string> {
  const directory = await resolveExportDirectory(outRoot, exportId);
  try {
    return await readFile(path.join(directory, 'messages.md'), 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', `Export "${exportId}" does not contain messages.md.`);
    }
    throw error;
  }
}

export async function readExportJsonRaw(outRoot: string, exportId: string): Promise<string> {
  const directory = await resolveExportDirectory(outRoot, exportId);
  try {
    return await readFile(path.join(directory, 'messages.json'), 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', `Export "${exportId}" does not contain messages.json.`);
    }
    throw error;
  }
}

const EXTENSION_CONTENT_TYPES = new Map<string, string>([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'],
  ['.svg', 'image/svg+xml'],
  ['.mp4', 'video/mp4'],
  ['.webm', 'video/webm'],
  ['.mov', 'video/quicktime'],
  ['.pdf', 'application/pdf'],
  ['.txt', 'text/plain'],
  ['.json', 'application/json'],
  ['.md', 'text/markdown'],
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
]);

function bytesMatch(buffer: Buffer, offset: number, bytes: readonly number[]): boolean {
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

export function sniffImageContentType(buffer: Buffer): string | undefined {
  if (buffer.length >= 4 && bytesMatch(buffer, 0, [0x89, 0x50, 0x4e, 0x47])) {
    return 'image/png';
  }
  if (buffer.length >= 3 && bytesMatch(buffer, 0, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (buffer.length >= 4 && bytesMatch(buffer, 0, [0x47, 0x49, 0x46, 0x38])) {
    return 'image/gif';
  }
  if (buffer.length >= 12 && bytesMatch(buffer, 0, [0x52, 0x49, 0x46, 0x46]) && bytesMatch(buffer, 8, [0x57, 0x45, 0x42, 0x50])) {
    return 'image/webp';
  }
  return undefined;
}

function contentTypeForMedia(filename: string, buffer: Buffer): string {
  const extensionContentType = EXTENSION_CONTENT_TYPES.get(path.extname(filename).toLowerCase());
  if (extensionContentType !== undefined) {
    return extensionContentType;
  }
  return sniffImageContentType(buffer) ?? 'application/octet-stream';
}

function isSafeRasterImage(contentType: string): boolean {
  return contentType === 'image/png'
    || contentType === 'image/jpeg'
    || contentType === 'image/gif'
    || contentType === 'image/webp'
    || contentType === 'image/avif'
    || contentType === 'image/bmp';
}

async function resolveExistingInside(root: string, candidate: string): Promise<string> {
  let realRoot: string;
  let realCandidate: string;
  try {
    [realRoot, realCandidate] = await Promise.all([realpath(root), realpath(candidate)]);
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', 'Requested media file was not found.');
    }
    throw error;
  }
  if (!pathInside(realRoot, realCandidate)) {
    throw new ExportStoreError('INVALID_MEDIA_FILENAME', 'Media filename escapes the export media directory.');
  }
  return realCandidate;
}

export async function readExportMedia(outRoot: string, exportId: string, filename: string): Promise<ExportMediaFile> {
  assertValidMediaFilename(filename);
  const mediaRoot = path.resolve(await resolveExportDirectory(outRoot, exportId), 'media');
  const candidate = path.resolve(mediaRoot, filename);
  if (!pathInside(mediaRoot, candidate)) {
    throw new ExportStoreError('INVALID_MEDIA_FILENAME', 'Media filename escapes the export media directory.');
  }

  let realMediaRoot: string;
  try {
    realMediaRoot = await realpath(mediaRoot);
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new ExportStoreError('EXPORT_NOT_FOUND', 'Requested media file was not found.');
    }
    throw error;
  }
  if (realMediaRoot !== mediaRoot) {
    throw new ExportStoreError('INVALID_MEDIA_FILENAME', 'Media directory must not be a symlink.');
  }

  const safePath = await resolveExistingInside(mediaRoot, candidate);
  const entry = await stat(safePath);
  if (!entry.isFile()) {
    throw new ExportStoreError('EXPORT_NOT_FOUND', 'Requested media file was not found.');
  }
  const buffer = await readFile(safePath);
  const contentType = contentTypeForMedia(filename, buffer);
  return {
    buffer,
    contentType,
    isSafeRasterImage: isSafeRasterImage(contentType),
  };
}

export function sanitizeOutputName(rawName: string): string {
  const normalized = rawName
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/\.{2,}/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^[.-]+|[.-]+$/gu, '');
  const trimmed = Array.from(normalized).slice(0, 80).join('').replace(/^[.-]+|[.-]+$/gu, '');
  if (trimmed === '') {
    return 'export';
  }
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu.test(trimmed) ? `${trimmed}-export` : trimmed;
}
