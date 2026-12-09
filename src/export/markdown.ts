import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  CrawlExportBundle,
  ForwardedSnapshot,
  MediaAsset,
  NormalizedEmbed,
  NormalizedMessage,
} from '../shared/types.ts';
import { sortMessagesAscending } from '../crawl/normalizer.ts';

async function writeTextAtomic(destination: string, contents: string): Promise<void> {
  const temporaryPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, contents, 'utf8');
  await rename(temporaryPath, destination);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatUtcMinute(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return timestamp;
  }
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`;
}

export function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug === '' ? 'thread' : slug;
}

export function threadMarkdownFilename(threadId: string, threadName: string): string {
  return `${threadId}_${slugify(threadName)}.md`;
}

function quoteBlock(text: string): string[] {
  return text.split('\n').map((line) => line.trimEnd() === '' ? '>' : `> ${line.trimEnd()}`);
}

function markdownInline(value: string): string {
  return value
    .replace(/\r\n?|\n/g, ' ')
    .replace(/[\\[\]()*_`<>#]/g, '\\$&');
}

function markdownDestination(value: string): string {
  return encodeURI(value)
    .replace(/\\/g, '%5C')
    .replace(/#/g, '%23')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E');
}

function renderEmbed(embed: NormalizedEmbed): string[] {
  const lines: string[] = [];
  const title = markdownInline(embed.title ?? embed.url ?? 'Untitled embed');
  const url = embed.url === undefined ? undefined : markdownDestination(embed.url);
  lines.push(`**Embed**: ${url !== undefined ? `[${title}](${url})` : title}`);
  if (embed.authorName !== undefined) {
    lines.push(`- Author: ${markdownInline(embed.authorName)}`);
  }
  if (embed.description !== undefined && embed.description.trim() !== '') {
    lines.push(...quoteBlock(embed.description));
  }
  for (const field of embed.fields ?? []) {
    lines.push(`- **${markdownInline(field.name)}**: ${field.value}`);
  }
  return lines;
}

function mediaLink(asset: MediaAsset, mediaPrefix: string): string | undefined {
  if (asset.localPath === undefined) {
    return undefined;
  }
  return markdownDestination(`${mediaPrefix}${asset.localPath}`);
}

function renderMediaAsset(asset: MediaAsset, mediaPrefix: string): string {
  const localLink = mediaLink(asset, mediaPrefix);
  if (asset.status === 'downloaded' && localLink !== undefined) {
    const filename = markdownInline(asset.filename);
    return asset.isImage
      ? `![${filename}](${localLink})`
      : `[${filename}](${localLink})`;
  }
  const filename = markdownInline(asset.filename);
  const originalUrl = markdownDestination(asset.originalUrl);
  if (asset.status === 'failed') {
    const reason = markdownInline(asset.error ?? 'unknown error');
    return `- Download failed: [${filename}](${originalUrl}) — ${reason}`;
  }
  return `- [${filename}](${originalUrl}) (not downloaded)`;
}

function renderForward(forward: ForwardedSnapshot, mediaPrefix: string): string[] {
  const lines = [`**Forwarded message** · ${formatUtcMinute(forward.timestamp)}`];
  if (forward.content.trim() !== '') {
    lines.push(...quoteBlock(forward.content));
  }
  for (const embed of forward.embeds) {
    lines.push(...renderEmbed(embed));
  }
  for (const asset of forward.media) {
    lines.push(renderMediaAsset(asset, mediaPrefix));
  }
  return lines;
}

function renderReply(message: NormalizedMessage): string | undefined {
  const replyTo = message.replyTo;
  if (replyTo === undefined) {
    return undefined;
  }
  if (!replyTo.available) {
    return `> ↩ Replying to ([#${replyTo.messageId}]): [tin nhắn gốc đã bị xóa / không khả dụng]`;
  }
  const targetName = markdownInline(replyTo.authorName ?? 'unknown');
  const excerpt = markdownInline(replyTo.excerpt ?? '');
  return `> ↩ Replying to **${targetName}** ([#${replyTo.messageId}]): "${excerpt}"`;
}

function renderMessage(
  message: NormalizedMessage,
  input: {
    mediaPrefix: string;
    threadLinks: ReadonlyMap<string, { filename: string; name: string; messageCount: number }>;
    insideThreadFile: boolean;
  },
): string {
  const lines: string[] = [
    `### **${markdownInline(message.author.displayName)}** (@${markdownInline(message.author.username)}) · ${formatUtcMinute(message.timestamp)} · [#${message.id}]`,
  ];
  const reply = renderReply(message);
  if (reply !== undefined) {
    lines.push(reply);
  }
  if (message.content.trim() !== '') {
    lines.push('', message.content);
  }

  if (message.embeds.length > 0) {
    lines.push('');
    for (const embed of message.embeds) {
      lines.push(...renderEmbed(embed));
    }
  }

  for (const forward of message.forwards) {
    lines.push('', ...renderForward(forward, input.mediaPrefix));
  }

  if (message.media.length > 0) {
    lines.push('');
    for (const asset of message.media) {
      lines.push(renderMediaAsset(asset, input.mediaPrefix));
    }
  }

  if (!input.insideThreadFile && message.threadId !== undefined) {
    const thread = input.threadLinks.get(message.threadId);
    if (thread !== undefined) {
      lines.push(
        '',
        `Thread: [${markdownInline(thread.name)} (${thread.messageCount} messages)](${markdownDestination(`threads/${thread.filename}`)})`,
      );
    }
  }

  return lines.join('\n');
}

function renderHeader(
  bundle: CrawlExportBundle,
  input?: { threadName?: string; threadId?: string; messageCount?: number },
): string[] {
  const lines = ['# Discord Conversation Export', ''];
  if (bundle.guild !== undefined) {
    lines.push(`- Guild: **${markdownInline(bundle.guild.name)}** (\`${bundle.guild.id}\`)`);
  }
  lines.push(`- Channel: **#${markdownInline(bundle.channel.name)}** (\`${bundle.channel.id}\`)`);
  if (bundle.channel.topic !== undefined && bundle.channel.topic !== null && bundle.channel.topic !== '') {
    lines.push(`- Topic: ${markdownInline(bundle.channel.topic)}`);
  }
  if (input?.threadId !== undefined && input.threadName !== undefined) {
    lines.push(`- Thread: **${markdownInline(input.threadName)}** (\`${input.threadId}\`)`);
  }
  lines.push(`- Exported at: ${bundle.exportedAt}`);
  lines.push(`- Messages: ${input?.messageCount ?? bundle.messageCount}`);
  lines.push(`- Media downloaded: ${bundle.mediaDownloaded}`);
  lines.push(`- Media failed: ${bundle.mediaFailed}`);
  return lines;
}

function renderDocument(
  bundle: CrawlExportBundle,
  messages: readonly NormalizedMessage[],
  input: {
    mediaPrefix: string;
    threadLinks: ReadonlyMap<string, { filename: string; name: string; messageCount: number }>;
    insideThreadFile: boolean;
    threadName?: string;
    threadId?: string;
  },
): string {
  const orderedMessages = sortMessagesAscending([...messages]);
  const lines = renderHeader(bundle, {
    threadName: input.threadName,
    threadId: input.threadId,
    messageCount: orderedMessages.length,
  });
  lines.push('', '---', '');
  for (const message of orderedMessages) {
    lines.push(renderMessage(message, input), '');
  }
  return `${lines.join('\n')}\n`;
}

export async function writeMarkdownExport(
  bundle: CrawlExportBundle,
  outputDir: string,
): Promise<string[]> {
  await mkdir(outputDir, { recursive: true });
  const threadLinks = new Map<string, { filename: string; name: string; messageCount: number }>();
  for (const thread of bundle.threads) {
    threadLinks.set(thread.id, {
      filename: threadMarkdownFilename(thread.id, thread.name),
      name: thread.name,
      messageCount: thread.messageCount,
    });
  }

  const writtenPaths: string[] = [];
  const mainPath = path.join(outputDir, 'messages.md');
  await writeTextAtomic(mainPath, renderDocument(bundle, bundle.messages, {
    mediaPrefix: '',
    threadLinks,
    insideThreadFile: false,
  }));
  writtenPaths.push(mainPath);

  if (bundle.threads.length > 0) {
    const threadsDirectory = path.join(outputDir, 'threads');
    await mkdir(threadsDirectory, { recursive: true });
    for (const thread of bundle.threads) {
      const link = threadLinks.get(thread.id);
      if (link === undefined) {
        continue;
      }
      const destination = path.join(threadsDirectory, link.filename);
      await writeTextAtomic(destination, renderDocument(bundle, thread.messages, {
        mediaPrefix: '../',
        threadLinks,
        insideThreadFile: true,
        threadName: thread.name,
        threadId: thread.id,
      }));
      writtenPaths.push(destination);
    }
  }

  return writtenPaths;
}
