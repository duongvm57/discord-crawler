import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DiscordCrawlerError } from '../shared/errors.ts';
import type { ForwardedSnapshot, MediaAsset, NormalizedEmbed, NormalizedMessage, ReplyRef } from '../shared/types.ts';

export const CHECKPOINT_FILENAME = '.checkpoint.json';
const CHECKPOINT_VERSION = 1;

export interface CheckpointThreadState {
  id: string;
  name: string;
  parentMessageId?: string;
  messages: NormalizedMessage[];
  completed: boolean;
}

export interface CrawlCheckpoint {
  version: number;
  channelId: string;
  guildId?: string;
  messages: NormalizedMessage[];
  threads: CheckpointThreadState[];
  resolvedUsers?: Record<string, string>;
  resolvedChannels?: Record<string, string>;
  oldestMessageId?: string;
  newestMessageId?: string;
  completedThreads: string[];
  updatedAt: string;
}

export function checkpointPath(outputDir: string): string {
  return path.join(outputDir, CHECKPOINT_FILENAME);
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
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.id === 'string'
    && typeof value.channelId === 'string'
    && typeof value.timestamp === 'string'
    && typeof value.content === 'string'
    && typeof value.rawContent === 'string'
    && isRecord(value.author)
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

function isCheckpointThread(value: unknown): value is CheckpointThreadState {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.completed === 'boolean'
    && Array.isArray(value.messages)
    && value.messages.every(isNormalizedMessage)
    && (value.parentMessageId === undefined || typeof value.parentMessageId === 'string');
}

function isStringMap(value: unknown): value is Record<string, string> {
  return isRecord(value)
    && Object.entries(value).every(([key, entry]) => key !== '' && typeof entry === 'string');
}

function isCrawlCheckpoint(value: unknown): value is CrawlCheckpoint {
  if (!isRecord(value)) {
    return false;
  }
  return value.version === CHECKPOINT_VERSION
    && typeof value.channelId === 'string'
    && (value.guildId === undefined || typeof value.guildId === 'string')
    && Array.isArray(value.messages)
    && value.messages.every(isNormalizedMessage)
    && Array.isArray(value.threads)
    && value.threads.every(isCheckpointThread)
    && (value.resolvedUsers === undefined || isStringMap(value.resolvedUsers))
    && (value.resolvedChannels === undefined || isStringMap(value.resolvedChannels))
    && (value.oldestMessageId === undefined || typeof value.oldestMessageId === 'string')
    && (value.newestMessageId === undefined || typeof value.newestMessageId === 'string')
    && Array.isArray(value.completedThreads)
    && value.completedThreads.every((threadId) => typeof threadId === 'string')
    && typeof value.updatedAt === 'string';
}

function forbiddenCheckpointKey(key: string): boolean {
  return /^(?:authorization|cookie|set-cookie|x-[a-z0-9_-]+)$/i.test(key);
}

function assertNoSensitiveKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      assertNoSensitiveKeys(entry);
    }
    return;
  }
  if (!isRecord(value)) {
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (forbiddenCheckpointKey(key)) {
      throw new DiscordCrawlerError(
        'CHECKPOINT_UNSAFE',
        `Refusing to write checkpoint containing sensitive key "${key}".`,
      );
    }
    assertNoSensitiveKeys(entry);
  }
}

export async function loadCrawlCheckpoint(
  outputDir: string,
  channelId: string,
): Promise<CrawlCheckpoint | undefined> {
  let serialized: string;
  try {
    serialized = await readFile(checkpointPath(outputDir), 'utf8');
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }

  try {
    const parsed: unknown = JSON.parse(serialized);
    assertNoSensitiveKeys(parsed);
    if (!isCrawlCheckpoint(parsed) || parsed.channelId !== channelId) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export async function saveCrawlCheckpoint(
  outputDir: string,
  checkpoint: Omit<CrawlCheckpoint, 'updatedAt' | 'version'> & Partial<Pick<CrawlCheckpoint, 'updatedAt'>>,
): Promise<CrawlCheckpoint> {
  assertNoSensitiveKeys(checkpoint);
  const completeCheckpoint: CrawlCheckpoint = {
    ...checkpoint,
    version: CHECKPOINT_VERSION,
    updatedAt: checkpoint.updatedAt ?? new Date().toISOString(),
  };

  await mkdir(outputDir, { recursive: true });
  const destination = checkpointPath(outputDir);
  const temporaryPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(completeCheckpoint, null, 2)}\n`, 'utf8');
  await rename(temporaryPath, destination);
  return completeCheckpoint;
}
