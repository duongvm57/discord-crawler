import type {
  DiscordChannel,
  DiscordRawEmbed,
  DiscordRawMessage,
  DiscordRawMessageReference,
  DiscordRawUser,
  ForwardedSnapshot,
  MediaAsset,
  NormalizedAuthor,
  NormalizedEmbed,
  NormalizedMessage,
  ReplyRef,
} from '../shared/types.ts';
import { compareSnowflakes } from './snowflake.ts';
import { filenameFromUrl, isImageMedia } from '../media/downloader.ts';

const EXCERPT_MAX_LENGTH = 160;
const USER_MENTION_PATTERN = /<@!?(\d+)>/g;
const CHANNEL_MENTION_PATTERN = /<#(\d+)>/g;

export interface NormalizationContext {
  channels?: readonly DiscordChannel[];
  userCache?: Map<string, DiscordRawUser>;
  messageLookup?: Map<string, DiscordRawMessage>;
}

export function messageLookupKey(channelId: string, messageId: string): string {
  return `${channelId}:${messageId}`;
}

export function compareMessagesAscending(
  left: Pick<NormalizedMessage, 'id' | 'timestamp'>,
  right: Pick<NormalizedMessage, 'id' | 'timestamp'>,
): number {
  const leftTime = Date.parse(left.timestamp);
  const rightTime = Date.parse(right.timestamp);
  if (leftTime !== rightTime) {
    return leftTime - rightTime;
  }
  return compareSnowflakes(left.id, right.id);
}

export function sortMessagesAscending<T extends Pick<NormalizedMessage, 'id' | 'timestamp'>>(messages: T[]): T[] {
  return messages.sort(compareMessagesAscending);
}

export function indexRawMessages(
  messages: readonly DiscordRawMessage[],
  lookup: Map<string, DiscordRawMessage> = new Map(),
): Map<string, DiscordRawMessage> {
  for (const message of messages) {
    lookup.set(messageLookupKey(message.channel_id, message.id), message);
    if (message.referenced_message !== null && message.referenced_message !== undefined) {
      lookup.set(
        messageLookupKey(message.referenced_message.channel_id, message.referenced_message.id),
        message.referenced_message,
      );
    }
  }
  return lookup;
}

function rememberUser(cache: Map<string, DiscordRawUser>, user: DiscordRawUser | undefined): void {
  if (user !== undefined) {
    cache.set(user.id, user);
  }
}

function rememberMessageUsers(message: DiscordRawMessage, cache: Map<string, DiscordRawUser>): void {
  rememberUser(cache, message.author);
  for (const mention of message.mentions ?? []) {
    rememberUser(cache, mention);
  }
  if (message.referenced_message !== null && message.referenced_message !== undefined) {
    rememberMessageUsers(message.referenced_message, cache);
  }
}

function displayName(user: DiscordRawUser): string {
  const globalName = user.global_name?.trim();
  return globalName !== undefined && globalName !== '' ? globalName : user.username;
}

function normalizeAuthor(user: DiscordRawUser): NormalizedAuthor {
  return {
    id: user.id,
    username: user.username,
    displayName: displayName(user),
    bot: user.bot === true,
  };
}

function channelLookup(channels: readonly DiscordChannel[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const channel of channels) {
    result.set(channel.id, channel.name);
  }
  return result;
}

export function resolveMentions(
  content: string,
  users: ReadonlyMap<string, DiscordRawUser>,
  channels: ReadonlyMap<string, string>,
): string {
  return content
    .replace(USER_MENTION_PATTERN, (original, userId: string) => {
      const user = users.get(userId);
      return user === undefined ? original : `@${displayName(user)}`;
    })
    .replace(CHANNEL_MENTION_PATTERN, (original, channelId: string) => {
      const channelName = channels.get(channelId);
      return channelName === undefined ? original : `#${channelName}`;
    });
}

function compactWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function excerptFromMessage(message: DiscordRawMessage, users: ReadonlyMap<string, DiscordRawUser>, channels: ReadonlyMap<string, string>): string | undefined {
  const resolved = compactWhitespace(resolveMentions(message.content, users, channels));
  let excerpt = resolved;
  if (excerpt === '') {
    const attachmentNames = (message.attachments ?? []).map((attachment) => attachment.filename).filter((name) => name !== '');
    if (attachmentNames.length > 0) {
      excerpt = `[attachment: ${attachmentNames.join(', ')}]`;
    } else {
      const embedTitle = message.embeds?.find((embed) => embed.title !== undefined && embed.title !== '')?.title;
      if (embedTitle !== undefined) {
        excerpt = `[embed: ${embedTitle}]`;
      }
    }
  }
  if (excerpt === '') {
    return undefined;
  }
  if (excerpt.length <= EXCERPT_MAX_LENGTH) {
    return excerpt;
  }
  return `${excerpt.slice(0, EXCERPT_MAX_LENGTH - 3)}...`;
}

function normalizeEmbed(embed: DiscordRawEmbed): NormalizedEmbed {
  const result: NormalizedEmbed = {};
  if (embed.title !== undefined) {
    result.title = embed.title;
  }
  if (embed.description !== undefined) {
    result.description = embed.description;
  }
  if (embed.url !== undefined) {
    result.url = embed.url;
  }
  if (embed.author?.name !== undefined) {
    result.authorName = embed.author.name;
  }
  if (embed.fields !== undefined) {
    result.fields = embed.fields.map((field) => ({ name: field.name, value: field.value }));
  }
  return result;
}

function embedMediaAssets(
  messageId: string,
  embed: DiscordRawEmbed,
  embedIndex: number,
  forwarded: boolean,
): MediaAsset[] {
  const result: MediaAsset[] = [];
  const candidates: Array<{
    kind: 'image' | 'thumbnail';
    value?: { url?: string; proxy_url?: string };
  }> = [
    { kind: 'image', value: embed.image },
    { kind: 'thumbnail', value: embed.thumbnail },
  ];

  for (const candidate of candidates) {
    const url = candidate.value?.url ?? candidate.value?.proxy_url;
    if (url === undefined || url === '') {
      continue;
    }
    const assetSource = forwarded
      ? 'forward_embed'
      : candidate.kind === 'image'
        ? 'embed_image'
        : 'embed_thumbnail';
    result.push({
      id: `${messageId}_embed_${embedIndex}_${candidate.kind}`,
      source: assetSource,
      originalUrl: url,
      filename: filenameFromUrl(url, `${candidate.kind}-${embedIndex}.png`),
      isImage: true,
      status: 'skipped',
    });
  }
  return result;
}

function attachmentAsset(
  messageId: string,
  attachment: NonNullable<DiscordRawMessage['attachments']>[number],
  index: number,
  source: 'attachment' | 'forward_attachment',
): MediaAsset {
  return {
    id: attachment.id || `${messageId}_attachment_${index}`,
    source,
    originalUrl: attachment.url,
    filename: attachment.filename || filenameFromUrl(attachment.url),
    contentType: attachment.content_type,
    isImage: isImageMedia(attachment.filename, attachment.content_type),
    status: 'skipped',
  };
}

function extractEmbeds(
  messageId: string,
  embeds: readonly DiscordRawEmbed[] | undefined,
  forward: boolean,
): { embeds: NormalizedEmbed[]; media: MediaAsset[] } {
  const normalizedEmbeds: NormalizedEmbed[] = [];
  const media: MediaAsset[] = [];
  for (const [embedIndex, embed] of (embeds ?? []).entries()) {
    normalizedEmbeds.push(normalizeEmbed(embed));
    media.push(...embedMediaAssets(messageId, embed, embedIndex, forward));
  }
  return { embeds: normalizedEmbeds, media };
}

function normalizeForwardedSnapshots(
  message: DiscordRawMessage,
  users: ReadonlyMap<string, DiscordRawUser>,
  channels: ReadonlyMap<string, string>,
): ForwardedSnapshot[] {
  return (message.message_snapshots ?? []).map((snapshot, snapshotIndex) => {
    const snapshotId = `${message.id}_forward_${snapshotIndex}`;
    const attachments = (snapshot.message.attachments ?? []).map((attachment, attachmentIndex) => attachmentAsset(
      snapshotId,
      attachment,
      attachmentIndex,
      'forward_attachment',
    ));
    const extracted = extractEmbeds(snapshotId, snapshot.message.embeds, true);
    return {
      content: resolveMentions(snapshot.message.content, users, channels),
      timestamp: snapshot.message.timestamp,
      media: [...attachments, ...extracted.media],
      embeds: extracted.embeds,
    };
  });
}

function referenceTargetFromLookup(
  reference: DiscordRawMessageReference,
  fallbackChannelId: string,
  lookup: ReadonlyMap<string, DiscordRawMessage>,
): DiscordRawMessage | undefined {
  if (reference.message_id === undefined) {
    return undefined;
  }
  const channelId = reference.channel_id ?? fallbackChannelId;
  return lookup.get(messageLookupKey(channelId, reference.message_id));
}

function buildReplyReference(
  message: DiscordRawMessage,
  users: ReadonlyMap<string, DiscordRawUser>,
  channels: ReadonlyMap<string, string>,
  lookup: ReadonlyMap<string, DiscordRawMessage>,
  normalizedLookup?: ReadonlyMap<string, NormalizedMessage>,
): ReplyRef | undefined {
  const reference = message.message_reference;
  if (reference?.message_id === undefined || reference.type === 1) {
    return undefined;
  }

  const targetChannelId = reference.channel_id ?? message.channel_id;
  const targetMessageId = reference.message_id;
  const embeddedTarget = message.referenced_message ?? undefined;
  const target = embeddedTarget ?? referenceTargetFromLookup(reference, message.channel_id, lookup);
  if (target !== undefined) {
    return {
      messageId: targetMessageId,
      channelId: targetChannelId,
      authorId: target.author.id,
      authorName: displayName(target.author),
      excerpt: excerptFromMessage(target, users, channels),
      available: true,
    };
  }

  const normalizedTarget = normalizedLookup?.get(messageLookupKey(targetChannelId, targetMessageId));
  if (normalizedTarget !== undefined) {
    let excerpt = compactWhitespace(normalizedTarget.content);
    if (excerpt === '' && normalizedTarget.media.length > 0) {
      excerpt = `[attachment: ${normalizedTarget.media.map((asset) => asset.filename).join(', ')}]`;
    }
    return {
      messageId: targetMessageId,
      channelId: targetChannelId,
      authorId: normalizedTarget.author.id,
      authorName: normalizedTarget.author.displayName,
      excerpt: excerpt === '' ? undefined : excerpt.slice(0, EXCERPT_MAX_LENGTH),
      available: true,
    };
  }

  return {
    messageId: targetMessageId,
    channelId: targetChannelId,
    available: false,
  };
}

function normalizeMessage(
  message: DiscordRawMessage,
  users: Map<string, DiscordRawUser>,
  channels: ReadonlyMap<string, string>,
  lookup: ReadonlyMap<string, DiscordRawMessage>,
): NormalizedMessage {
  const attachmentMedia = (message.attachments ?? []).map((attachment, index) => attachmentAsset(
    message.id,
    attachment,
    index,
    'attachment',
  ));
  const extracted = extractEmbeds(message.id, message.embeds, false);
  const normalized: NormalizedMessage = {
    id: message.id,
    channelId: message.channel_id,
    timestamp: message.timestamp,
    author: normalizeAuthor(message.author),
    content: resolveMentions(message.content, users, channels),
    rawContent: message.content,
    media: [...attachmentMedia, ...extracted.media],
    embeds: extracted.embeds,
    forwards: normalizeForwardedSnapshots(message, users, channels),
  };

  if (message.edited_timestamp !== undefined) {
    normalized.editedTimestamp = message.edited_timestamp;
  }
  if (message.thread !== undefined) {
    normalized.threadId = message.thread.id;
    normalized.threadName = message.thread.name;
  }
  const replyTo = buildReplyReference(message, users, channels, lookup);
  if (replyTo !== undefined) {
    normalized.replyTo = replyTo;
  }
  return normalized;
}

export function normalizeMessages(
  messages: readonly DiscordRawMessage[],
  context: NormalizationContext = {},
): NormalizedMessage[] {
  const users = context.userCache ?? new Map<string, DiscordRawUser>();
  const lookup = context.messageLookup ?? new Map<string, DiscordRawMessage>();
  indexRawMessages(messages, lookup);
  const channels = channelLookup(context.channels ?? []);

  for (const message of messages) {
    rememberMessageUsers(message, users);
  }

  const sortedInput = [...messages].sort(compareMessagesAscending);
  return sortedInput.map((message) => normalizeMessage(message, users, channels, lookup));
}

export function finalizeNormalizedMessages(
  messages: NormalizedMessage[],
  input: {
    rawMessages: readonly DiscordRawMessage[];
    channels?: readonly DiscordChannel[];
    userCache?: Map<string, DiscordRawUser>;
    allNormalizedMessages?: readonly NormalizedMessage[];
  },
): NormalizedMessage[] {
  const users = input.userCache ?? new Map<string, DiscordRawUser>();
  for (const rawMessage of input.rawMessages) {
    rememberMessageUsers(rawMessage, users);
  }
  const lookup = indexRawMessages(input.rawMessages);
  const channels = channelLookup(input.channels ?? []);
  const normalizedLookup = new Map<string, NormalizedMessage>();
  for (const normalized of input.allNormalizedMessages ?? messages) {
    normalizedLookup.set(messageLookupKey(normalized.channelId, normalized.id), normalized);
  }

  for (const normalized of messages) {
    const raw = lookup.get(messageLookupKey(normalized.channelId, normalized.id));
    normalized.content = resolveMentions(raw === undefined ? normalized.content : normalized.rawContent, users, channels);
    if (raw === undefined) {
      continue;
    }
    for (const [forwardIndex, forward] of normalized.forwards.entries()) {
      const snapshot = raw.message_snapshots?.[forwardIndex];
      if (snapshot !== undefined) {
        forward.content = resolveMentions(snapshot.message.content, users, channels);
      }
    }
    const replyTo = buildReplyReference(raw, users, channels, lookup, normalizedLookup);
    if (replyTo === undefined) {
      delete normalized.replyTo;
    } else {
      normalized.replyTo = replyTo;
    }
  }

  return sortMessagesAscending(messages);
}
