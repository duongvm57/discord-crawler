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

export interface CrawlPresetResolution {
  id: '50' | '200' | '7d' | '30d' | 'all';
  label: string;
  values: {
    limit?: number;
    after?: string;
  };
}

export interface HelperChannel {
  id: string;
  guildId?: string;
  name: string;
  type: number;
  parentId?: string | null;
  topic?: string | null;
}

export interface HelperThread extends HelperChannel {
  parentId: string;
  ownerId?: string;
  messageCount?: number;
  archived?: boolean;
  archiveTimestamp?: string;
}

export interface SelectableChannel extends HelperChannel {
  kind: 'channel' | 'thread';
}

export interface SelectionSummaryInput {
  sourceType?: 'guild' | 'dm';
  guildName?: string;
  channelName?: string;
  channelId?: string;
  scopeLabel?: string;
  mediaLabel?: string;
  includeThreads?: boolean;
  resume?: boolean;
}

export interface DateRangeBoundsValid {
  invalid: false;
  after?: string;
  before?: string;
}

export interface DateRangeBoundsInvalid {
  invalid: true;
  error: string;
}

export type DateRangeBoundsResult = DateRangeBoundsValid | DateRangeBoundsInvalid;

export interface DateRangeValues {
  from: string;
  to: string;
}

export interface IncrementalUpdatePayload {
  channel: string;
  guild?: string;
  after?: string;
  before?: string;
  resume: true;
  outputName: string;
}

export function resolveDateRangeBounds(fromDateStr: unknown, toDateStr: unknown): DateRangeBoundsResult;
export function monthDateRange(year: unknown, month: unknown): DateRangeValues | undefined;
export function shiftDateRangeByMonth(fromDateStr: unknown, toDateStr: unknown, delta: unknown): DateRangeValues | undefined;
export function formatRangeSuffix(fromDateStr: unknown, toDateStr: unknown): string;
export function buildIncrementalUpdatePayload(exportId: unknown, bundle: unknown): IncrementalUpdatePayload | undefined;
export function resolveCrawlPreset(presetId: unknown, nowMs?: number): CrawlPresetResolution | undefined;
export function filterSelectableChannels(channels: readonly HelperChannel[], threads: readonly HelperThread[], query?: unknown): SelectableChannel[];
export function buildSelectionSummary(selection?: SelectionSummaryInput): string;
