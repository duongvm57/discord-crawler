export const DEFAULT_CDP_PORT = 41829;

export interface CdpOptions {
  host?: string;
  port?: number;
  authTimeoutMs?: number;
  requestTimeoutMs?: number;
}

export interface RawApiResponse<T = unknown> {
  status: number;
  headers: Record<string, string>;
  body: T;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon?: string | null;
}

export interface DiscordChannel {
  id: string;
  guildId?: string;
  name: string;
  type: number;
  parentId?: string | null;
  topic?: string | null;
}

export interface DiscordThread extends DiscordChannel {
  parentId: string;
  ownerId?: string;
  messageCount?: number;
  archived?: boolean;
  archiveTimestamp?: string;
}

export interface FetchMessagesParams {
  limit?: number;
  before?: string;
  after?: string;
  around?: string;
}

export interface DiscordApiClient {
  listGuilds(): Promise<DiscordGuild[]>;
  listGuildChannels(guildId: string): Promise<DiscordChannel[]>;
  listDmChannels(): Promise<DiscordChannel[]>;
  listActiveGuildThreads(guildId: string): Promise<DiscordThread[]>;
  listArchivedThreads(channelId: string, kind?: 'public' | 'private'): Promise<DiscordThread[]>;
  fetchMessages(channelId: string, params?: FetchMessagesParams): Promise<DiscordRawMessage[]>;
  close(): Promise<void>;
}

export interface DiscordRawUser {
  id: string;
  username: string;
  global_name?: string | null;
  discriminator?: string;
  bot?: boolean;
}

export interface DiscordRawAttachment {
  id: string;
  filename: string;
  content_type?: string;
  size: number;
  url: string;
  proxy_url?: string;
  width?: number | null;
  height?: number | null;
}

export interface DiscordRawEmbed {
  title?: string;
  description?: string;
  url?: string;
  author?: { name?: string; url?: string };
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  image?: { url?: string; proxy_url?: string; width?: number; height?: number };
  thumbnail?: { url?: string; proxy_url?: string; width?: number; height?: number };
}

export interface DiscordRawMessageReference {
  message_id?: string;
  channel_id?: string;
  guild_id?: string;
  type?: number;
}

export interface DiscordRawMessageSnapshot {
  message: {
    content: string;
    timestamp: string;
    attachments?: DiscordRawAttachment[];
    embeds?: DiscordRawEmbed[];
  };
}

export interface DiscordRawMessage {
  id: string;
  channel_id: string;
  author: DiscordRawUser;
  content: string;
  timestamp: string;
  edited_timestamp?: string | null;
  type: number;
  mentions?: DiscordRawUser[];
  mention_roles?: string[];
  attachments?: DiscordRawAttachment[];
  embeds?: DiscordRawEmbed[];
  message_reference?: DiscordRawMessageReference;
  referenced_message?: DiscordRawMessage | null;
  message_snapshots?: DiscordRawMessageSnapshot[];
  thread?: {
    id: string;
    name: string;
    type: number;
    parent_id?: string;
    message_count?: number;
  };
}

export interface NormalizedAuthor {
  id: string;
  username: string;
  displayName: string;
  bot: boolean;
}

export interface ReplyRef {
  messageId: string;
  channelId?: string;
  authorId?: string;
  authorName?: string;
  excerpt?: string;
  available: boolean;
}

export interface MediaAsset {
  id: string;
  source: 'attachment' | 'embed_image' | 'embed_thumbnail' | 'forward_attachment' | 'forward_embed';
  originalUrl: string;
  filename: string;
  contentType?: string;
  isImage: boolean;
  status: 'downloaded' | 'skipped' | 'failed';
  localPath?: string;
  bytes?: number;
  error?: string;
}

export interface NormalizedEmbed {
  title?: string;
  description?: string;
  url?: string;
  authorName?: string;
  fields?: Array<{ name: string; value: string }>;
}

export interface ForwardedSnapshot {
  content: string;
  timestamp: string;
  media: MediaAsset[];
  embeds: NormalizedEmbed[];
}

export interface NormalizedMessage {
  id: string;
  channelId: string;
  timestamp: string;
  editedTimestamp?: string | null;
  author: NormalizedAuthor;
  content: string;
  rawContent: string;
  replyTo?: ReplyRef;
  threadId?: string;
  threadName?: string;
  media: MediaAsset[];
  embeds: NormalizedEmbed[];
  forwards: ForwardedSnapshot[];
}

export type MediaMode = 'images' | 'all' | 'none';
export type ExportFormat = 'md' | 'json' | 'both';

export interface CrawlOptions {
  guild?: string;
  channel: string;
  outputDir: string;
  format: ExportFormat;
  media: MediaMode;
  includeThreads: boolean;
  limit?: number;
  after?: string;
  before?: string;
  resume: boolean;
  mediaConcurrency: number;
}

export interface CrawlExportBundle {
  exportedAt: string;
  guild?: { id: string; name: string };
  channel: { id: string; name: string; topic?: string | null };
  messageCount: number;
  mediaDownloaded: number;
  mediaFailed: number;
  messages: NormalizedMessage[];
  threads: Array<{
    id: string;
    name: string;
    parentMessageId?: string;
    messageCount: number;
    messages: NormalizedMessage[];
  }>;
}

export interface DoctorOptions {
  host?: string;
  port?: number;
  restart?: boolean;
  authTimeoutMs?: number;
}

export interface DoctorReport {
  ok: boolean;
  host: string;
  port: number;
  cdpReachable: boolean;
  targetFound: boolean;
  targetTitle?: string;
  authCaptured: boolean;
  restarted?: boolean;
  discordPath?: string;
  message: string;
}

export interface RestartDiscordOptions {
  port?: number;
  timeoutMs?: number;
}

export interface RestartDiscordResult {
  restarted: boolean;
  host: string;
  port: number;
  discordPath: string;
}

export type CreateClientOptions = CdpOptions & {
  restartDiscord?: boolean;
};
