import { DiscordApiError } from '../shared/errors.ts';
import type {
  DiscordApiClient,
  DiscordChannel,
  DiscordGuild,
  DiscordRawMessage,
  DiscordThread,
  FetchMessagesParams,
  RawApiResponse,
} from '../shared/types.ts';

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 5_000;
const MAX_GUILD_PAGES = 20;
const MAX_ARCHIVED_THREAD_PAGES = 100;
const ARCHIVED_THREADS_PAGE_LIMIT = 100;
const GUILDS_PAGE_LIMIT = 200;

export interface ApiRequestExecutor {
  executeApi<T>(path: string, timeoutMs?: number, method?: string): Promise<RawApiResponse<T>>;
  close(): Promise<void>;
}

export type SleepFunction = (ms: number) => Promise<void>;

export interface DiscordApiClientDependencies {
  sleep?: SleepFunction;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function nullableStringValue(value: unknown): string | null | undefined {
  if (value === null) {
    return null;
  }
  return stringValue(value);
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function invalidPayload(label: string): DiscordApiError {
  return new DiscordApiError('API_HTTP_ERROR', `Discord trả về payload không đúng contract tại ${label}.`);
}

function expectArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw invalidPayload(label);
  }
  return value;
}

function expectRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw invalidPayload(label);
  }
  return value;
}

function expectString(value: unknown, label: string): string {
  const parsed = stringValue(value);
  if (parsed === undefined) {
    throw invalidPayload(label);
  }
  return parsed;
}

function expectNumber(value: unknown, label: string): number {
  const parsed = numberValue(value);
  if (parsed === undefined) {
    throw invalidPayload(label);
  }
  return parsed;
}

function omitReactions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => omitReactions(entry));
  }
  if (!isRecord(value)) {
    return value;
  }

  const result: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    if (key !== 'reactions') {
      result[key] = omitReactions(entryValue);
    }
  }
  return result;
}

function isRawUser(value: unknown): boolean {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.username !== 'string') {
    return false;
  }
  return (value.global_name === undefined || typeof value.global_name === 'string' || value.global_name === null)
    && (value.discriminator === undefined || typeof value.discriminator === 'string')
    && (value.bot === undefined || typeof value.bot === 'boolean');
}

function isRawAttachment(value: unknown): boolean {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.filename === 'string'
    && typeof value.size === 'number'
    && typeof value.url === 'string'
    && (value.content_type === undefined || typeof value.content_type === 'string')
    && (value.proxy_url === undefined || typeof value.proxy_url === 'string')
    && (value.width === undefined || typeof value.width === 'number' || value.width === null)
    && (value.height === undefined || typeof value.height === 'number' || value.height === null);
}

function optionalStringValid(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function optionalNumberValid(value: unknown): boolean {
  return value === undefined || typeof value === 'number';
}

function isRawEmbedMedia(value: unknown): boolean {
  return isRecord(value)
    && optionalStringValid(value.url)
    && optionalStringValid(value.proxy_url)
    && optionalNumberValid(value.width)
    && optionalNumberValid(value.height);
}

function isRawEmbed(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const authorValid = value.author === undefined || (isRecord(value.author)
    && optionalStringValid(value.author.name)
    && optionalStringValid(value.author.url));
  const imageValid = value.image === undefined || isRawEmbedMedia(value.image);
  const thumbnailValid = value.thumbnail === undefined || isRawEmbedMedia(value.thumbnail);
  const fieldsValid = value.fields === undefined || (Array.isArray(value.fields) && value.fields.every((field) => (
    isRecord(field)
    && typeof field.name === 'string'
    && typeof field.value === 'string'
    && (field.inline === undefined || typeof field.inline === 'boolean')
  )));
  return authorValid && imageValid && thumbnailValid && fieldsValid
    && optionalStringValid(value.title)
    && optionalStringValid(value.description)
    && optionalStringValid(value.url);
}

function isRawMessageReference(value: unknown): boolean {
  return isRecord(value)
    && optionalStringValid(value.message_id)
    && optionalStringValid(value.channel_id)
    && optionalStringValid(value.guild_id)
    && optionalNumberValid(value.type);
}

function isRawMessageSnapshot(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.message)) {
    return false;
  }
  const message = value.message;
  return typeof message.content === 'string'
    && typeof message.timestamp === 'string'
    && (message.attachments === undefined || (Array.isArray(message.attachments) && message.attachments.every(isRawAttachment)))
    && (message.embeds === undefined || (Array.isArray(message.embeds) && message.embeds.every(isRawEmbed)));
}

function isRawMessageThread(value: unknown): boolean {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.type === 'number'
    && optionalStringValid(value.parent_id)
    && optionalNumberValid(value.message_count);
}

function isRawMessage(value: unknown, depth = 0): boolean {
  if (!isRecord(value)
    || typeof value.id !== 'string'
    || typeof value.channel_id !== 'string'
    || !isRawUser(value.author)
    || typeof value.content !== 'string'
    || typeof value.timestamp !== 'string'
    || typeof value.type !== 'number'
    || depth > 8
  ) {
    return false;
  }

  const mentionValid = value.mentions === undefined || (Array.isArray(value.mentions) && value.mentions.every(isRawUser));
  const rolesValid = value.mention_roles === undefined || (Array.isArray(value.mention_roles) && value.mention_roles.every((role) => typeof role === 'string'));
  const attachmentsValid = value.attachments === undefined || (Array.isArray(value.attachments) && value.attachments.every(isRawAttachment));
  const embedsValid = value.embeds === undefined || (Array.isArray(value.embeds) && value.embeds.every(isRawEmbed));
  const referenceValid = value.message_reference === undefined || isRawMessageReference(value.message_reference);
  const referencedValid = value.referenced_message === undefined
    || value.referenced_message === null
    || isRawMessage(value.referenced_message, depth + 1);
  const snapshotsValid = value.message_snapshots === undefined || (Array.isArray(value.message_snapshots) && value.message_snapshots.every(isRawMessageSnapshot));
  const threadValid = value.thread === undefined || isRawMessageThread(value.thread);
  const editedValid = value.edited_timestamp === undefined || typeof value.edited_timestamp === 'string' || value.edited_timestamp === null;

  return mentionValid && rolesValid && attachmentsValid && embedsValid && referenceValid && referencedValid && snapshotsValid && threadValid && editedValid;
}

function parseMessages(value: unknown): DiscordRawMessage[] {
  const entries = expectArray(value, 'messages');
  return entries.map((entry) => {
    const stripped = omitReactions(entry);
    if (!isRawMessage(stripped)) {
      throw invalidPayload('messages');
    }
    return stripped as DiscordRawMessage;
  });
}

function mapGuild(value: unknown): DiscordGuild {
  const record = expectRecord(value, 'guilds');
  return {
    id: expectString(record.id, 'guilds.id'),
    name: expectString(record.name, 'guilds.name'),
    icon: nullableStringValue(record.icon),
  };
}

function recipientName(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return stringValue(value.global_name) ?? stringValue(value.username);
}

function fallbackChannelName(record: Record<string, unknown>, id: string): string {
  const directName = stringValue(record.name);
  if (directName !== undefined) {
    return directName;
  }
  if (Array.isArray(record.recipients)) {
    const names = record.recipients.map(recipientName).filter((name): name is string => name !== undefined);
    if (names.length > 0) {
      return names.join(', ');
    }
  }
  return `DM ${id}`;
}

function mapChannel(value: unknown): DiscordChannel {
  const record = expectRecord(value, 'channels');
  const id = expectString(record.id, 'channels.id');
  return {
    id,
    guildId: stringValue(record.guild_id),
    name: fallbackChannelName(record, id),
    type: expectNumber(record.type, 'channels.type'),
    parentId: nullableStringValue(record.parent_id),
    topic: nullableStringValue(record.topic),
  };
}

function mapThread(value: unknown): DiscordThread {
  const record = expectRecord(value, 'threads');
  const channel = mapChannel(record);
  if (channel.parentId === undefined || channel.parentId === null) {
    throw invalidPayload('threads.parent_id');
  }
  const metadata = isRecord(record.thread_metadata) ? record.thread_metadata : {};
  return {
    ...channel,
    parentId: channel.parentId,
    ownerId: stringValue(record.owner_id),
    messageCount: numberValue(record.message_count),
    archived: booleanValue(metadata.archived),
    archiveTimestamp: stringValue(metadata.archive_timestamp),
  };
}

function appendQuery(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      query.set(key, String(value));
    }
  }
  const serialized = query.toString();
  return serialized.length > 0 ? `${path}?${serialized}` : path;
}

function parseRetryAfterMs(response: RawApiResponse<unknown>): number | undefined {
  if (isRecord(response.body) && typeof response.body.retry_after === 'number') {
    return Math.max(0, response.body.retry_after * 1_000);
  }

  const retryAfter = response.headers['retry-after'];
  if (retryAfter === undefined) {
    return undefined;
  }
  const seconds = Number.parseFloat(retryAfter);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1_000);
  }
  const dateMs = Date.parse(retryAfter);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

function isServerErrorStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

export class CdpDiscordApiClient implements DiscordApiClient {
  readonly #executor: ApiRequestExecutor;
  readonly #sleep: SleepFunction;
  readonly #maxRetries: number;
  readonly #retryBaseDelayMs: number;
  #closed = false;

  constructor(executor: ApiRequestExecutor, deps: DiscordApiClientDependencies = {}) {
    this.#executor = executor;
    this.#sleep = deps.sleep ?? defaultSleep;
    this.#maxRetries = deps.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.#retryBaseDelayMs = deps.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  }

  async listGuilds(): Promise<DiscordGuild[]> {
    const guilds: DiscordGuild[] = [];
    const seen = new Set<string>();
    let after: string | undefined;

    for (let page = 0; page < MAX_GUILD_PAGES; page += 1) {
      const batch = await this.request(appendQuery('/api/v9/users/@me/guilds', {
        limit: GUILDS_PAGE_LIMIT,
        after,
      }));
      const mapped = expectArray(batch, 'guilds').map(mapGuild);
      let addedNewGuild = false;
      for (const guild of mapped) {
        if (!seen.has(guild.id)) {
          seen.add(guild.id);
          guilds.push(guild);
          addedNewGuild = true;
        }
      }
      if (mapped.length < GUILDS_PAGE_LIMIT || !addedNewGuild) {
        break;
      }
      after = mapped[mapped.length - 1]?.id;
      if (after === undefined) {
        break;
      }
    }

    return guilds;
  }

  async listGuildChannels(guildId: string): Promise<DiscordChannel[]> {
    const body = await this.request(`/api/v9/guilds/${encodeURIComponent(guildId)}/channels`);
    return expectArray(body, 'guild channels').map(mapChannel);
  }

  async listDmChannels(): Promise<DiscordChannel[]> {
    const body = await this.request('/api/v9/users/@me/channels');
    return expectArray(body, 'dm channels').map(mapChannel);
  }

  async listActiveGuildThreads(guildId: string): Promise<DiscordThread[]> {
    const body = await this.request(`/api/v9/guilds/${encodeURIComponent(guildId)}/threads/active`);
    const record = expectRecord(body, 'active threads');
    return expectArray(record.threads, 'active threads.threads').map(mapThread);
  }

  async listArchivedThreads(channelId: string, kind: 'public' | 'private' = 'public'): Promise<DiscordThread[]> {
    const threads: DiscordThread[] = [];
    const seenThreadIds = new Set<string>();
    const seenPageSignatures = new Set<string>();
    let before: string | undefined;

    for (let page = 0; page < MAX_ARCHIVED_THREAD_PAGES; page += 1) {
      const body = await this.request(appendQuery(
        `/api/v9/channels/${encodeURIComponent(channelId)}/threads/archived/${kind}`,
        { limit: ARCHIVED_THREADS_PAGE_LIMIT, before },
      ));
      const record = expectRecord(body, 'archived threads');
      const batch = expectArray(record.threads, 'archived threads.threads').map(mapThread);
      let addedNewThread = false;
      for (const thread of batch) {
        if (!seenThreadIds.has(thread.id)) {
          seenThreadIds.add(thread.id);
          threads.push(thread);
          addedNewThread = true;
        }
      }

      const hasMore = record.has_more === true;
      const lastThread = batch[batch.length - 1];
      const nextBefore = lastThread?.archiveTimestamp;
      if (!hasMore || batch.length === 0 || nextBefore === undefined || !addedNewThread) {
        break;
      }
      const pageSignature = `${batch[0]?.id ?? ''}:${lastThread?.id ?? ''}:${batch.length}`;
      if (seenPageSignatures.has(pageSignature)) {
        break;
      }
      seenPageSignatures.add(pageSignature);
      before = nextBefore;
    }

    return threads;
  }

  async fetchMessages(channelId: string, params: FetchMessagesParams = {}): Promise<DiscordRawMessage[]> {
    let limit: number | undefined;
    if (params.limit !== undefined && Number.isFinite(params.limit)) {
      limit = Math.min(100, Math.max(1, Math.trunc(params.limit)));
    }
    const body = await this.request(appendQuery(`/api/v9/channels/${encodeURIComponent(channelId)}/messages`, {
      limit,
      before: params.before,
      after: params.after,
      around: params.around,
    }));
    return parseMessages(body);
  }

  async close(): Promise<void> {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    await this.#executor.close();
  }

  async request(path: string): Promise<unknown> {
    if (this.#closed) {
      throw new DiscordApiError('API_HTTP_ERROR', 'DiscordApiClient đã đóng.');
    }

    let rateLimitRetries = 0;
    let serverErrorRetries = 0;

    for (;;) {
      const response = await this.#executor.executeApi<unknown>(path);
      if (response.status >= 200 && response.status < 300) {
        return response.body;
      }

      if (response.status === 429) {
        const retryAfterMs = parseRetryAfterMs(response) ?? this.#retryBaseDelayMs;
        if (rateLimitRetries >= this.#maxRetries) {
          throw new DiscordApiError(
            'API_RATE_LIMITED',
            `Discord rate limit vẫn còn sau ${rateLimitRetries} lần retry.`,
            { status: 429, retryAfterMs },
          );
        }
        rateLimitRetries += 1;
        await this.#sleep(retryAfterMs);
        continue;
      }

      if (isServerErrorStatus(response.status)) {
        if (serverErrorRetries >= this.#maxRetries) {
          throw new DiscordApiError(
            'API_HTTP_ERROR',
            `Discord server trả về HTTP ${response.status} sau ${serverErrorRetries} lần retry.`,
            { status: response.status },
          );
        }
        const delayMs = Math.min(MAX_RETRY_DELAY_MS, this.#retryBaseDelayMs * (2 ** serverErrorRetries));
        serverErrorRetries += 1;
        await this.#sleep(delayMs);
        continue;
      }

      if (response.status === 401) {
        throw new DiscordApiError(
          'API_FORBIDDEN',
          'Discord trả về 401 Unauthorized; Authorization hiện tại có thể đã hết hạn, hãy đăng nhập/tương tác lại trên Discord Desktop rồi chạy lại.',
          { status: 401 },
        );
      }
      if (response.status === 403) {
        throw new DiscordApiError('API_FORBIDDEN', 'Discord trả về 403 Forbidden cho resource này.', { status: 403 });
      }
      if (response.status >= 400 && response.status < 500) {
        throw new DiscordApiError('API_HTTP_ERROR', `Discord API trả về HTTP ${response.status}.`, { status: response.status });
      }

      throw new DiscordApiError('API_HTTP_ERROR', `Discord API trả về HTTP status không hỗ trợ: ${response.status}.`, {
        status: response.status,
      });
    }
  }
}
