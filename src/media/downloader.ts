import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pLimit from 'p-limit';
import { redactSensitiveText } from '../shared/errors.ts';
import type { MediaAsset, MediaMode, NormalizedMessage } from '../shared/types.ts';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.svg']);
const DEFAULT_RETRY_COUNT = 2;
const DEFAULT_BASE_RETRY_DELAY_MS = 100;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const MAX_BASENAME_LENGTH = 80;

export interface FetchResponseLike {
  status: number;
  ok?: boolean;
  headers?: {
    get(name: string): string | null;
  };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type MediaFetch = (url: string, init?: { signal: AbortSignal }) => Promise<FetchResponseLike>;

export interface MediaDownloaderDependencies {
  fetch?: MediaFetch;
  sleep?: (milliseconds: number) => Promise<void>;
  maxRetries?: number;
  baseRetryDelayMs?: number;
  requestTimeoutMs?: number;
}

interface ResolvedMediaDownloaderDependencies extends Required<MediaDownloaderDependencies> {
  requestTimeoutMs: number;
}

interface AssetReference {
  asset: MediaAsset;
  messageId: string;
  index: number;
}

class HttpResponseError extends Error {
  readonly retriable: boolean;

  constructor(status: number, retriable: boolean) {
    super(`HTTP ${status}`);
    this.name = 'HttpResponseError';
    this.retriable = retriable;
  }
}

class MediaRequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Media request timed out after ${timeoutMs}ms`);
    this.name = 'MediaRequestTimeoutError';
  }
}

interface AttemptResult {
  response: FetchResponseLike;
  contents?: Buffer;
}

async function performAttempt(
  fetchImplementation: MediaFetch,
  url: string,
  signal: AbortSignal,
): Promise<AttemptResult> {
  const response = await fetchImplementation(url, { signal });
  const ok = response.ok ?? (response.status >= 200 && response.status < 300);
  if (!ok) {
    return { response };
  }
  return { response, contents: Buffer.from(await response.arrayBuffer()) };
}

async function performAttemptWithTimeout(
  fetchImplementation: MediaFetch,
  url: string,
  timeoutMs: number,
): Promise<AttemptResult> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      reject(new MediaRequestTimeoutError(timeoutMs));
      controller.abort();
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      performAttempt(fetchImplementation, url, controller.signal),
      timeout,
    ]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export function isImageMedia(filename: string | undefined, contentType: string | undefined): boolean {
  if (contentType?.startsWith('image/') === true) {
    return true;
  }
  if (filename === undefined) {
    return false;
  }
  return IMAGE_EXTENSIONS.has(path.posix.extname(filename).toLowerCase());
}

export function filenameFromUrl(originalUrl: string, fallback = 'attachment'): string {
  try {
    const parsed = new URL(originalUrl);
    const basename = parsed.pathname.split('/').filter(Boolean).pop();
    if (basename !== undefined && basename !== '') {
      return decodeURIComponent(basename);
    }
  } catch {
  }
  return fallback;
}

export function sanitizeFilename(filename: string): string {
  const withoutSeparators = filename
    .replace(/[\0/\\]/g, '_')
    .replace(/[<>"|?*:\u0000-\u001f]/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  const extension = path.posix.extname(withoutSeparators);
  const safeExtension = extension.length <= 20 && /^\.[A-Za-z0-9]+$/.test(extension) ? extension : '';
  const stem = safeExtension === '' ? withoutSeparators : withoutSeparators.slice(0, -safeExtension.length);
  const cleanStem = stem
    .replace(/^\.+/, '')
    .replace(/\.{2,}/g, '_')
    .replace(/^[-_\s]+|[-_\s]+$/g, '')
    .slice(0, MAX_BASENAME_LENGTH);
  const finalStem = cleanStem === '' ? 'file' : cleanStem;
  return `${finalStem}${safeExtension.toLowerCase()}`;
}

export function buildMediaFilename(messageId: string, index: number, originalFilename: string): string {
  const safeMessageId = messageId.replace(/[^A-Za-z0-9_-]/g, '_');
  return `${safeMessageId}_${index}_${sanitizeFilename(originalFilename)}`;
}

function collectAssetReferences(messages: readonly NormalizedMessage[]): AssetReference[] {
  const references: AssetReference[] = [];
  for (const message of messages) {
    let index = 0;
    for (const asset of message.media) {
      references.push({ asset, messageId: message.id, index });
      index += 1;
    }
    for (const forward of message.forwards) {
      for (const asset of forward.media) {
        references.push({ asset, messageId: message.id, index });
        index += 1;
      }
    }
  }
  return references;
}

function shouldDownload(asset: MediaAsset, mode: MediaMode): boolean {
  if (mode === 'none') {
    return false;
  }
  if (mode === 'images') {
    return asset.isImage;
  }
  return true;
}

function retryDelayMs(response: FetchResponseLike, attempt: number, baseDelayMs: number): number {
  const retryAfter = response.headers?.get('retry-after');
  if (retryAfter !== null && retryAfter !== undefined) {
    const seconds = Number.parseFloat(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.ceil(seconds * 1000);
    }
    const retryAt = Date.parse(retryAfter);
    if (!Number.isNaN(retryAt)) {
      return Math.max(0, retryAt - Date.now());
    }
  }
  return baseDelayMs * (2 ** attempt);
}

async function writeFileAtomic(destination: string, contents: Buffer): Promise<void> {
  const temporaryPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, contents);
  await rename(temporaryPath, destination);
}

async function existingFileSize(destination: string): Promise<number | undefined> {
  try {
    const result = await stat(destination);
    return result.isFile() ? result.size : undefined;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function downloadOneAsset(
  reference: AssetReference,
  outputDir: string,
  dependencies: ResolvedMediaDownloaderDependencies,
): Promise<void> {
  const { asset, messageId, index } = reference;
  const originalFilename = asset.filename.trim() === ''
    ? filenameFromUrl(asset.originalUrl)
    : asset.filename;
  const filename = buildMediaFilename(messageId, index, originalFilename);
  const mediaDirectory = path.join(outputDir, 'media');
  const destination = path.join(mediaDirectory, filename);
  const relativePath = `media/${filename}`;

  await mkdir(mediaDirectory, { recursive: true });

  const existingSize = await existingFileSize(destination);
  if (existingSize !== undefined && existingSize > 0) {
    asset.status = 'downloaded';
    asset.localPath = relativePath;
    asset.bytes = existingSize;
    delete asset.error;
    return;
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= dependencies.maxRetries; attempt += 1) {
    try {
      const result = await performAttemptWithTimeout(
        dependencies.fetch,
        asset.originalUrl,
        dependencies.requestTimeoutMs,
      );
      const response = result.response;
      const retriable = response.status === 429 || response.status >= 500;
      if (retriable && attempt < dependencies.maxRetries) {
        await dependencies.sleep(retryDelayMs(response, attempt, dependencies.baseRetryDelayMs));
        continue;
      }

      const ok = response.ok ?? (response.status >= 200 && response.status < 300);
      if (!ok) {
        throw new HttpResponseError(response.status, retriable);
      }
      if (result.contents === undefined) {
        throw new Error('Response body was empty');
      }

      const contents = result.contents;
      await writeFileAtomic(destination, contents);
      asset.status = 'downloaded';
      asset.localPath = relativePath;
      asset.bytes = contents.byteLength;
      const contentType = response.headers?.get('content-type');
      if (asset.contentType === undefined && contentType !== null && contentType !== undefined) {
        asset.contentType = contentType;
      }
      delete asset.error;
      return;
    } catch (error) {
      lastError = error;
      if (error instanceof HttpResponseError && !error.retriable) {
        break;
      }
      if (attempt < dependencies.maxRetries) {
        await dependencies.sleep(dependencies.baseRetryDelayMs * (2 ** attempt));
      }
    }
  }

  asset.status = 'failed';
  delete asset.localPath;
  delete asset.bytes;
  const message = lastError instanceof Error ? lastError.message : String(lastError);
  asset.error = redactSensitiveText(message);
}

export async function downloadMediaForMessages(
  messages: readonly NormalizedMessage[],
  options: {
    outputDir: string;
    mode: MediaMode;
    concurrency?: number;
    requestTimeoutMs?: number;
  },
  dependencies: MediaDownloaderDependencies = {},
): Promise<void> {
  const requestedConcurrency = Math.trunc(options.concurrency ?? 4);
  const concurrency = Number.isSafeInteger(requestedConcurrency) && requestedConcurrency > 0
    ? requestedConcurrency
    : 4;
  const limit = pLimit(concurrency);
  const requestedTimeout = Math.trunc(options.requestTimeoutMs ?? dependencies.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);
  const requestTimeoutMs = Number.isSafeInteger(requestedTimeout) && requestedTimeout > 0
    ? requestedTimeout
    : DEFAULT_REQUEST_TIMEOUT_MS;
  const resolvedDependencies: ResolvedMediaDownloaderDependencies = {
    fetch: dependencies.fetch ?? ((url: string, init?: { signal: AbortSignal }) => fetch(url, { signal: init?.signal })),
    sleep: dependencies.sleep ?? defaultSleep,
    maxRetries: Math.max(0, Math.trunc(dependencies.maxRetries ?? DEFAULT_RETRY_COUNT)),
    baseRetryDelayMs: Math.max(0, dependencies.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS),
    requestTimeoutMs,
  };

  const tasks: Array<Promise<void>> = [];
  for (const reference of collectAssetReferences(messages)) {
    if (!shouldDownload(reference.asset, options.mode)) {
      reference.asset.status = 'skipped';
      delete reference.asset.localPath;
      delete reference.asset.bytes;
      delete reference.asset.error;
      continue;
    }
    tasks.push(limit(() => downloadOneAsset(reference, options.outputDir, resolvedDependencies)));
  }
  await Promise.all(tasks);
}
