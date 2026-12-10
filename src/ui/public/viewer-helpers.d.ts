export interface HelperAuthor {
  id: string;
  username: string;
  displayName: string;
  bot: boolean;
}

export interface HelperMediaAsset {
  id: string;
  originalUrl: string;
  filename: string;
  isImage: boolean;
  status: 'downloaded' | 'skipped' | 'failed';
  localPath?: string;
  bytes?: number;
  error?: string;
}

export interface HelperEmbed {
  title?: string;
  description?: string;
  url?: string;
  authorName?: string;
  fields?: Array<{ name: string; value: string }>;
}

export interface HelperForward {
  content: string;
  timestamp: string;
  media: HelperMediaAsset[];
  embeds: HelperEmbed[];
}

export interface HelperMessage {
  id: string;
  channelId: string;
  timestamp: string;
  author: HelperAuthor;
  content: string;
  rawContent: string;
  replyTo?: {
    messageId: string;
    authorId?: string;
    authorName?: string;
    excerpt?: string;
    available: boolean;
  };
  threadId?: string;
  threadName?: string;
  media: HelperMediaAsset[];
  embeds: HelperEmbed[];
  forwards: HelperForward[];
}

export interface MessageFilters {
  query?: string;
  authorId?: string;
  onlyMedia?: boolean;
  onlyReplies?: boolean;
}

export interface MarkdownContext {
  guildName?: string;
  channelName?: string;
  threadName?: string;
  topic?: string | null;
  exportedAt?: string;
}

export interface MessageSegment {
  type: 'text' | 'link' | 'mention' | 'channel';
  text: string;
  href?: string;
}

export function isSafeHttpUrl(value: unknown): boolean;
export function extractMediaFilename(localPath: unknown): string | undefined;
export function buildMediaUrl(exportId: unknown, localPath: unknown): string | undefined;
export function filterMessages(messages: readonly HelperMessage[], filters?: MessageFilters): HelperMessage[];
export function buildFilteredMarkdown(context: MarkdownContext, messages: readonly HelperMessage[]): string;
export function formatTimestamp(isoString: unknown): string;
export function suggestOutputName(channelName: unknown): string;
export function parseMessageSegments(content: unknown): MessageSegment[];
