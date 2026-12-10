import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { redactSensitiveText } from '../shared/errors.ts';
import type {
  CrawlOptions,
  CreateClientOptions,
  DiscordApiClient,
} from '../shared/types.ts';
import { createDiscordApiClient } from '../core/index.ts';
import { crawlChannel, CrawlCancelledError, type CrawlerProgressUpdate, type CrawlDependencies } from '../crawl/crawler.ts';
import { writeJsonExport } from '../export/json.ts';
import { writeMarkdownExport } from '../export/markdown.ts';
import { sanitizeOutputName } from './exports-store.ts';
import type {
  CrawlJobSummary,
  CrawlJobStatus,
  CrawlProgressEvent,
  UiCrawlRequest,
  UiCrawlChannel,
} from './types.ts';

export type CrawlJobManagerErrorCode = 'JOB_NOT_FOUND' | 'JOB_ALREADY_RUNNING' | 'JOB_MANAGER_CLOSED';

export class CrawlJobManagerError extends Error {
  readonly code: CrawlJobManagerErrorCode;

  constructor(code: CrawlJobManagerErrorCode, message: string) {
    super(redactSensitiveText(message));
    this.name = 'CrawlJobManagerError';
    this.code = code;
  }
}

export interface CrawlJobManagerDependencies {
  createClient?: (options?: CreateClientOptions) => Promise<DiscordApiClient>;
  crawlChannel?: UiCrawlChannel;
  writeJsonExport?: typeof writeJsonExport;
  writeMarkdownExport?: typeof writeMarkdownExport;
}

export interface CrawlJobManagerOptions extends CrawlJobManagerDependencies {
  outRoot: string;
  cdpHost?: string;
  cdpPort?: number;
  maxJobs?: number;
}

interface ManagedJob {
  summary: CrawlJobSummary;
  controller: AbortController;
  listeners: Set<(event: CrawlProgressEvent) => void>;
}

interface ActiveRun {
  jobId: string;
  promise: Promise<void>;
}

function isTerminalStatus(status: CrawlJobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function createAbortError(): Error {
  return new CrawlCancelledError();
}

function errorText(error: unknown): string {
  return redactSensitiveText(error instanceof Error ? error.message : String(error));
}

function copySummary(summary: CrawlJobSummary): CrawlJobSummary {
  return { ...summary };
}

function defaultOutputName(channel: string, jobId: string): string {
  const timestamp = new Date().toISOString().replace(/[-:.TZ]/gu, '').slice(0, 14);
  return sanitizeOutputName(`${channel}-${timestamp}-${jobId.slice(0, 8)}`);
}

export class CrawlJobManager {
  private readonly outRoot: string;
  private readonly cdpHost?: string;
  private readonly cdpPort?: number;
  private readonly maxJobs: number;
  private readonly createClient: (options?: CreateClientOptions) => Promise<DiscordApiClient>;
  private readonly crawlChannel: UiCrawlChannel;
  private readonly writeJsonExport: typeof writeJsonExport;
  private readonly writeMarkdownExport: typeof writeMarkdownExport;
  private readonly jobs = new Map<string, ManagedJob>();
  private activeRun?: ActiveRun;
  private closePromise?: Promise<void>;

  constructor(options: CrawlJobManagerOptions) {
    this.outRoot = path.resolve(options.outRoot);
    if (options.cdpHost !== undefined) {
      this.cdpHost = options.cdpHost;
    }
    if (options.cdpPort !== undefined) {
      this.cdpPort = options.cdpPort;
    }
    this.maxJobs = Math.max(1, options.maxJobs ?? 20);
    this.createClient = options.createClient ?? createDiscordApiClient;
    this.crawlChannel = options.crawlChannel ?? crawlChannel;
    this.writeJsonExport = options.writeJsonExport ?? writeJsonExport;
    this.writeMarkdownExport = options.writeMarkdownExport ?? writeMarkdownExport;
  }

  startJob(request: UiCrawlRequest): CrawlJobSummary {
    if (this.closePromise !== undefined) {
      throw new CrawlJobManagerError('JOB_MANAGER_CLOSED', 'Crawl job manager is closed.');
    }
    if (this.activeRun !== undefined
      || [...this.jobs.values()].some((job) => job.summary.status === 'queued' || job.summary.status === 'running')) {
      throw new CrawlJobManagerError('JOB_ALREADY_RUNNING', 'Another crawl job is already running.');
    }

    const jobId = randomUUID();
    const createdAt = new Date().toISOString();
    const outputName = request.outputName === undefined
      ? defaultOutputName(request.channel, jobId)
      : sanitizeOutputName(request.outputName);
    const outputDir = path.join(this.outRoot, outputName);
    const summary: CrawlJobSummary = {
      jobId,
      channel: request.channel,
      outputName,
      outputDir,
      status: 'queued',
      phase: 'connecting',
      messageCount: 0,
      threadCount: 0,
      mediaDownloaded: 0,
      mediaFailed: 0,
      message: 'Crawl job queued.',
      createdAt,
      updatedAt: createdAt,
    };
    if (request.guild !== undefined) {
      summary.guild = request.guild;
    }

    const job: ManagedJob = {
      summary,
      controller: new AbortController(),
      listeners: new Set(),
    };
    this.jobs.set(jobId, job);
    this.trimJobs();

    let settleActiveRun: () => void = () => {};
    const activePromise = new Promise<void>((resolve) => {
      settleActiveRun = resolve;
    });
    this.activeRun = { jobId, promise: activePromise };
    queueMicrotask(() => {
      void (async () => {
        try {
          await this.runJob(job, request, outputDir);
        } catch (error) {
          this.updateJob(job, {
            status: 'failed',
            phase: 'failed',
            message: 'Crawl job failed.',
            error: errorText(error),
            finishedAt: new Date().toISOString(),
          });
        } finally {
          if (this.activeRun?.jobId === jobId) {
            this.activeRun = undefined;
          }
          settleActiveRun();
        }
      })();
    });
    return copySummary(summary);
  }

  listJobs(): CrawlJobSummary[] {
    return [...this.jobs.values()]
      .reverse()
      .map((job) => copySummary(job.summary));
  }

  getJob(jobId: string): CrawlJobSummary | undefined {
    const job = this.jobs.get(jobId);
    return job === undefined ? undefined : copySummary(job.summary);
  }

  cancelJob(jobId: string): CrawlJobSummary {
    const job = this.jobs.get(jobId);
    if (job === undefined) {
      throw new CrawlJobManagerError('JOB_NOT_FOUND', `Crawl job "${jobId}" was not found.`);
    }
    this.requestCancellation(job);
    return copySummary(job.summary);
  }

  close(): Promise<void> {
    this.closePromise ??= (async () => {
      for (const job of this.jobs.values()) {
        this.requestCancellation(job);
      }
      const activeRun = this.activeRun;
      if (activeRun !== undefined) {
        await activeRun.promise;
      }
    })();
    return this.closePromise;
  }

  private requestCancellation(job: ManagedJob): void {
    if (job.summary.status !== 'queued' && job.summary.status !== 'running') {
      return;
    }
    job.controller.abort();
    this.updateJob(job, {
      status: 'cancelled',
      phase: 'cancelled',
      message: 'Crawl job cancelled.',
      finishedAt: new Date().toISOString(),
    });
  }

  subscribe(jobId: string, listener: (event: CrawlProgressEvent) => void): () => void {
    const job = this.jobs.get(jobId);
    if (job === undefined) {
      throw new CrawlJobManagerError('JOB_NOT_FOUND', `Crawl job "${jobId}" was not found.`);
    }
    job.listeners.add(listener);
    return () => {
      job.listeners.delete(listener);
    };
  }

  private trimJobs(): void {
    while (this.jobs.size > this.maxJobs) {
      const oldestTerminal = [...this.jobs.entries()].find(([, job]) => isTerminalStatus(job.summary.status));
      const candidate = oldestTerminal ?? [...this.jobs.entries()][0];
      if (candidate === undefined) {
        return;
      }
      this.jobs.delete(candidate[0]);
    }
  }

  private progressEvent(summary: CrawlJobSummary): CrawlProgressEvent {
    const event: CrawlProgressEvent = {
      jobId: summary.jobId,
      status: summary.status,
      phase: summary.phase,
      messageCount: summary.messageCount,
      threadCount: summary.threadCount,
      mediaDownloaded: summary.mediaDownloaded,
      mediaFailed: summary.mediaFailed,
      message: redactSensitiveText(summary.message),
      updatedAt: summary.updatedAt,
    };
    if (summary.currentThreadName !== undefined) {
      event.currentThreadName = summary.currentThreadName;
    }
    if (summary.exportId !== undefined) {
      event.exportId = summary.exportId;
    }
    if (summary.error !== undefined) {
      event.error = redactSensitiveText(summary.error);
    }
    return event;
  }

  private updateJob(job: ManagedJob, patch: Partial<CrawlJobSummary>): void {
    if (isTerminalStatus(job.summary.status)) {
      return;
    }
    Object.assign(job.summary, patch);
    job.summary.updatedAt = new Date().toISOString();
    if (patch.message !== undefined) {
      job.summary.message = redactSensitiveText(patch.message);
    }
    if (patch.error !== undefined) {
      job.summary.error = redactSensitiveText(patch.error);
    }
    const event = this.progressEvent(job.summary);
    for (const listener of [...job.listeners]) {
      try {
        listener(event);
      } catch {
      }
    }
  }

  private updateFromCrawlerProgress(job: ManagedJob, update: CrawlerProgressUpdate): void {
    if (update.currentThreadName === undefined) {
      delete job.summary.currentThreadName;
    } else {
      job.summary.currentThreadName = update.currentThreadName;
    }
    this.updateJob(job, {
      phase: update.phase,
      messageCount: update.messageCount,
      threadCount: update.threadCount,
      mediaDownloaded: update.mediaDownloaded,
      mediaFailed: update.mediaFailed,
      message: update.message,
    });
  }

  private clientOptions(): CreateClientOptions {
    const options: CreateClientOptions = {};
    if (this.cdpHost !== undefined) {
      options.host = this.cdpHost;
    }
    if (this.cdpPort !== undefined) {
      options.port = this.cdpPort;
    }
    return options;
  }

  private crawlOptions(request: UiCrawlRequest, outputDir: string): CrawlOptions {
    const options: CrawlOptions = {
      channel: request.channel,
      outputDir,
      format: request.format ?? 'both',
      media: request.media ?? 'images',
      includeThreads: request.includeThreads ?? true,
      resume: request.resume ?? false,
      mediaConcurrency: request.mediaConcurrency ?? 4,
    };
    if (request.guild !== undefined) {
      options.guild = request.guild;
    }
    if (request.limit !== undefined) {
      options.limit = request.limit;
    }
    if (request.after !== undefined) {
      options.after = request.after;
    }
    if (request.before !== undefined) {
      options.before = request.before;
    }
    return options;
  }

  private async runJob(job: ManagedJob, request: UiCrawlRequest, outputDir: string): Promise<void> {
    let client: DiscordApiClient | undefined;
    try {
      if (job.controller.signal.aborted) {
        throw createAbortError();
      }
      this.updateJob(job, {
        status: 'running',
        phase: 'connecting',
        message: 'Connecting to Discord Desktop.',
      });
      client = await this.createClient(this.clientOptions());
      if (job.controller.signal.aborted) {
        throw createAbortError();
      }

      const dependencies: CrawlDependencies = {
        signal: job.controller.signal,
        onProgress: (update) => {
          this.updateFromCrawlerProgress(job, update);
        },
      };
      const bundle = await this.crawlChannel(client, this.crawlOptions(request, outputDir), dependencies);
      if (job.controller.signal.aborted) {
        throw createAbortError();
      }

      this.updateJob(job, {
        phase: 'exporting',
        message: 'Writing export files.',
      });
      const format = request.format ?? 'both';
      if (format === 'json' || format === 'both') {
        await this.writeJsonExport(bundle, outputDir);
      }
      if (job.controller.signal.aborted) {
        throw createAbortError();
      }
      if (format === 'md' || format === 'both') {
        await this.writeMarkdownExport(bundle, outputDir);
      }
      if (job.controller.signal.aborted) {
        throw createAbortError();
      }

      const finishedAt = new Date().toISOString();
      this.updateJob(job, {
        status: 'completed',
        phase: 'done',
        exportId: path.basename(outputDir),
        messageCount: bundle.messageCount,
        threadCount: bundle.threads.length,
        mediaDownloaded: bundle.mediaDownloaded,
        mediaFailed: bundle.mediaFailed,
        message: 'Crawl completed.',
        finishedAt,
      });
    } catch (error) {
      if (isAbortError(error)) {
        const finishedAt = new Date().toISOString();
        this.updateJob(job, {
          status: 'cancelled',
          phase: 'cancelled',
          message: 'Crawl job cancelled.',
          finishedAt,
        });
      } else {
        const finishedAt = new Date().toISOString();
        this.updateJob(job, {
          status: 'failed',
          phase: 'failed',
          message: 'Crawl job failed.',
          error: errorText(error),
          finishedAt,
        });
      }
    } finally {
      if (client !== undefined) {
        try {
          await client.close();
        } catch (error) {
          this.updateJob(job, {
            status: 'failed',
            phase: 'failed',
            message: 'Crawl job failed while closing the Discord client.',
            error: errorText(error),
            finishedAt: new Date().toISOString(),
          });
        }
      }
    }
  }
}

export function createCrawlJobManager(options: CrawlJobManagerOptions): CrawlJobManager {
  return new CrawlJobManager(options);
}
