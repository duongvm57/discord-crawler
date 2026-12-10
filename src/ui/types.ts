import type {
  CrawlExportBundle,
  CrawlOptions,
  CreateClientOptions,
  DiscordApiClient,
  DoctorOptions,
  DoctorReport,
  ExportFormat,
  MediaMode,
} from '../shared/types.ts';
import type { CrawlDependencies } from '../crawl/crawler.ts';

export type CrawlJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export type CrawlProgressPhase = 'connecting'
  | 'resolving'
  | 'crawling_channel'
  | 'downloading_media'
  | 'crawling_threads'
  | 'exporting'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface CrawlProgressEvent {
  jobId: string;
  status: CrawlJobStatus;
  phase: CrawlProgressPhase;
  messageCount: number;
  threadCount: number;
  currentThreadName?: string;
  mediaDownloaded: number;
  mediaFailed: number;
  exportId?: string;
  message: string;
  error?: string;
  updatedAt: string;
}

export interface CrawlJobSummary {
  jobId: string;
  guild?: string;
  channel: string;
  outputName: string;
  outputDir: string;
  exportId?: string;
  status: CrawlJobStatus;
  phase: CrawlProgressPhase;
  messageCount: number;
  threadCount: number;
  currentThreadName?: string;
  mediaDownloaded: number;
  mediaFailed: number;
  message: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface ExportSummary {
  id: string;
  exportedAt: string;
  guild?: { id: string; name: string };
  channel: { id: string; name: string; topic?: string | null };
  messageCount: number;
  threadCount: number;
  mediaDownloaded: number;
  mediaFailed: number;
  hasMarkdown: boolean;
  hasJson: boolean;
  hasCheckpoint: boolean;
}

export interface UiCrawlRequest {
  guild?: string;
  channel: string;
  outputName?: string;
  format?: ExportFormat;
  media?: MediaMode;
  includeThreads?: boolean;
  limit?: number;
  after?: string;
  before?: string;
  resume?: boolean;
  mediaConcurrency?: number;
}

export type UiCrawlChannel = (
  client: DiscordApiClient,
  options: CrawlOptions,
  dependencies?: CrawlDependencies,
) => Promise<CrawlExportBundle>;

export interface UiServerOptions {
  port?: number;
  outRoot?: string;
  cdpHost?: string;
  cdpPort?: number;
  publicDir?: string;
  createClient?: (options?: CreateClientOptions) => Promise<DiscordApiClient>;
  runDoctor?: (options?: DoctorOptions) => Promise<DoctorReport>;
  crawlChannel?: UiCrawlChannel;
  writeJsonExport?: (bundle: CrawlExportBundle, outputDir: string) => Promise<string>;
  writeMarkdownExport?: (bundle: CrawlExportBundle, outputDir: string) => Promise<string[]>;
}

export interface UiServerHandle {
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
}
