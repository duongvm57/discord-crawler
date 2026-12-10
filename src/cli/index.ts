#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve as resolvePath } from 'node:path';
import { Command, CommanderError, InvalidArgumentError } from 'commander';
import { DiscordApiError, redactSensitiveText } from '../shared/errors.ts';
import type {
  CrawlOptions,
  CreateClientOptions,
  DiscordApiClient,
  DiscordChannel,
  DiscordThread,
  DoctorOptions,
  DoctorReport,
  ExportFormat,
  MediaMode,
} from '../shared/types.ts';
import { createDiscordApiClient, runDoctor as runCoreDoctor } from '../core/index.ts';
import { crawlChannel } from '../crawl/crawler.ts';
import { resolveGuildTarget } from '../crawl/target.ts';
import { writeJsonExport } from '../export/json.ts';
import { writeMarkdownExport } from '../export/markdown.ts';
import { startUiServer as startLocalUiServer } from '../ui/index.ts';
import type { UiServerHandle, UiServerOptions } from '../ui/types.ts';

export interface CliDependencies {
  createClient?: (options?: CreateClientOptions) => Promise<DiscordApiClient>;
  runDoctor?: (options?: DoctorOptions) => Promise<DoctorReport>;
  crawlChannel?: typeof crawlChannel;
  startUiServer?: (options?: UiServerOptions) => Promise<UiServerHandle>;
  openBrowser?: (url: string) => Promise<void> | void;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

type Output = (text: string) => void;

function defaultStdout(text: string): void {
  process.stdout.write(text);
}

function defaultStderr(text: string): void {
  process.stderr.write(text);
}

function lineWriter(output: Output): (text?: string) => void {
  return (text = '') => {
    output(`${text}\n`);
  };
}

function positiveInteger(value: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || String(parsed) !== value.trim()) {
    throw new InvalidArgumentError(`Expected a positive integer, got "${value}".`);
  }
  return parsed;
}

function portNumber(value: string): number {
  const parsed = positiveInteger(value);
  if (parsed > 65_535) {
    throw new InvalidArgumentError(`Expected a TCP port between 1 and 65535, got "${value}".`);
  }
  return parsed;
}

function exportFormat(value: string): ExportFormat {
  if (value === 'both' || value === 'md' || value === 'json') {
    return value;
  }
  throw new InvalidArgumentError(`Expected one of both, md, json; got "${value}".`);
}

function mediaMode(value: string): MediaMode {
  if (value === 'images' || value === 'all' || value === 'none') {
    return value;
  }
  throw new InvalidArgumentError(`Expected one of images, all, none; got "${value}".`);
}

function clientOptions(options: { cdpHost?: string; cdpPort?: number; restartDiscord?: boolean }): CreateClientOptions {
  const result: CreateClientOptions = {};
  if (options.cdpHost !== undefined) {
    result.host = options.cdpHost;
  }
  if (options.cdpPort !== undefined) {
    result.port = options.cdpPort;
  }
  if (options.restartDiscord === true) {
    result.restartDiscord = true;
  }
  return result;
}

function printJson(writeLine: (text?: string) => void, value: unknown): void {
  writeLine(JSON.stringify(value, null, 2));
}

function printDoctorReport(writeLine: (text?: string) => void, report: DoctorReport): void {
  writeLine(`CDP: ${report.cdpReachable ? 'reachable' : 'unreachable'} at ${report.host}:${report.port}`);
  writeLine(`Discord target: ${report.targetFound ? `found${report.targetTitle === undefined ? '' : ` (${report.targetTitle})`}` : 'not found'}`);
  writeLine(`Authorization capture: ${report.authCaptured ? 'captured' : 'not captured'}`);
  if (report.restarted === true) {
    writeLine('Discord restart: performed');
  }
  writeLine(report.message);
}

interface ChannelListingRow {
  id: string;
  name: string;
  type: number;
  kind: 'channel' | 'thread';
  parentId?: string | null;
  topic?: string | null;
}

function channelRow(channel: DiscordChannel): ChannelListingRow {
  const row: ChannelListingRow = {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    kind: 'channel',
  };
  if (channel.parentId !== undefined) {
    row.parentId = channel.parentId;
  }
  if (channel.topic !== undefined) {
    row.topic = channel.topic;
  }
  return row;
}

function threadRow(thread: DiscordThread): ChannelListingRow {
  return {
    id: thread.id,
    name: thread.name,
    type: thread.type,
    kind: 'thread',
    parentId: thread.parentId,
  };
}

function isForbidden(error: unknown): boolean {
  return error instanceof DiscordApiError
    && error.code === 'API_FORBIDDEN'
    && (error.status === undefined || error.status === 403);
}

function isIgnorableArchivedThreadsError(error: unknown): boolean {
  if (isForbidden(error)) {
    return true;
  }
  return error instanceof DiscordApiError
    && error.code === 'API_HTTP_ERROR'
    && (error.status === 400 || error.status === 404);
}

function supportsArchivedThreads(channel: DiscordChannel): boolean {
  return channel.type === 0 || channel.type === 5 || channel.type === 15 || channel.type === 16;
}

async function listChannelsWithOptionalThreads(
  client: DiscordApiClient,
  guildId: string,
  includeThreads: boolean,
): Promise<ChannelListingRow[]> {
  const channels = await client.listGuildChannels(guildId);
  const rows = channels.map(channelRow);
  if (!includeThreads) {
    return rows;
  }

  const seenThreadIds = new Set<string>();
  const addThread = (thread: DiscordThread): void => {
    if (!seenThreadIds.has(thread.id)) {
      seenThreadIds.add(thread.id);
      rows.push(threadRow(thread));
    }
  };

  try {
    for (const thread of await client.listActiveGuildThreads(guildId)) {
      addThread(thread);
    }
  } catch (error) {
    if (!isForbidden(error)) {
      throw error;
    }
  }
  for (const channel of channels) {
    if (!supportsArchivedThreads(channel)) {
      continue;
    }
    for (const kind of ['public', 'private'] as const) {
      try {
        for (const thread of await client.listArchivedThreads(channel.id, kind)) {
          addThread(thread);
        }
      } catch (error) {
        if (!isIgnorableArchivedThreadsError(error)) {
          throw error;
        }
      }
    }
  }
  return rows;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? `[${error.code}] ` : '';
    return `${code}${error.message}`;
  }
  return String(error);
}

function runningInsideWsl(): boolean {
  if (process.env.WSL_DISTRO_NAME !== undefined || process.env.WSL_INTEROP !== undefined) {
    return true;
  }
  if (process.platform !== 'linux') {
    return false;
  }
  try {
    return /microsoft|wsl/i.test(readFileSync('/proc/version', 'utf8'));
  } catch {
    return false;
  }
}

function browserLaunchCommand(url: string): { command: string; args: string[] } {
  if (process.platform === 'win32') {
    return { command: 'cmd.exe', args: ['/c', 'start', '""', url] };
  }
  if (process.platform === 'darwin') {
    return { command: 'open', args: [url] };
  }
  if (runningInsideWsl()) {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-Command', `Start-Process '${url.replace(/'/g, "''")}'`],
    };
  }
  return { command: 'xdg-open', args: [url] };
}

export function openBrowser(url: string): Promise<void> {
  const target = browserLaunchCommand(url);
  return new Promise((resolveOpen, rejectOpen) => {
    const child = spawn(target.command, target.args, {
      detached: true,
      stdio: 'ignore',
    });
    child.once('error', rejectOpen);
    child.once('spawn', () => {
      child.unref();
      resolveOpen();
    });
  });
}

function registerUiShutdown(handle: UiServerHandle): void {
  const closeServer = handle.close.bind(handle);
  let closing = false;
  const closeWithCleanup = async (): Promise<void> => {
    if (closing) {
      return;
    }
    closing = true;
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    await closeServer();
  };
  const onSigint = (): void => {
    void closeWithCleanup();
  };
  const onSigterm = (): void => {
    void closeWithCleanup();
  };
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);
  handle.close = closeWithCleanup;
}

export function createProgram(dependencies: CliDependencies = {}): Command {
  const stdout = dependencies.stdout ?? defaultStdout;
  const stderr = dependencies.stderr ?? defaultStderr;
  const writeLine = lineWriter(stdout);
  const program = new Command();

  program
    .name('discord-crawler')
    .description('Read-only Discord conversation crawler and exporter')
    .exitOverride()
    .configureOutput({
      writeOut: (text) => stdout(text),
      writeErr: (text) => stderr(redactSensitiveText(text)),
    });

  program
    .command('doctor')
    .description('Check Discord Desktop CDP connectivity and authentication capture')
    .option('--cdp-host <host>', 'CDP host')
    .option('--cdp-port <port>', 'CDP port', portNumber)
    .option('--restart', 'restart Discord with the remote debugging port enabled')
    .option('--json', 'print the doctor report as JSON')
    .action(async (options: { cdpHost?: string; cdpPort?: number; restart?: boolean; json?: boolean }) => {
      const doctor = dependencies.runDoctor ?? runCoreDoctor;
      const doctorOptions: DoctorOptions = {};
      if (options.cdpHost !== undefined) {
        doctorOptions.host = options.cdpHost;
      }
      if (options.cdpPort !== undefined) {
        doctorOptions.port = options.cdpPort;
      }
      if (options.restart === true) {
        doctorOptions.restart = true;
      }
      const report = await doctor(doctorOptions);
      if (options.json === true) {
        printJson(writeLine, report);
      } else {
        printDoctorReport(writeLine, report);
      }
      if (!report.ok) {
        process.exitCode = 1;
      }
    });

  program
    .command('guilds')
    .description('List Discord guilds visible to the signed-in account')
    .option('--cdp-host <host>', 'CDP host')
    .option('--cdp-port <port>', 'CDP port', portNumber)
    .option('--restart-discord', 'restart Discord with the remote debugging port enabled')
    .option('--json', 'print guilds as JSON')
    .action(async (options: { cdpHost?: string; cdpPort?: number; restartDiscord?: boolean; json?: boolean }) => {
      const createClient = dependencies.createClient ?? createDiscordApiClient;
      const client = await createClient(clientOptions(options));
      try {
        const guilds = await client.listGuilds();
        if (options.json === true) {
          printJson(writeLine, guilds);
        } else {
          for (const guild of guilds) {
            writeLine(`${guild.name}\t${guild.id}`);
          }
        }
      } finally {
        await client.close();
      }
    });

  program
    .command('channels')
    .description('List channels in a guild')
    .requiredOption('--guild <name-or-id>', 'guild name or ID')
    .option('--threads', 'include active and archived threads')
    .option('--cdp-host <host>', 'CDP host')
    .option('--cdp-port <port>', 'CDP port', portNumber)
    .option('--restart-discord', 'restart Discord with the remote debugging port enabled')
    .option('--json', 'print channels as JSON')
    .action(async (options: {
      guild: string;
      threads?: boolean;
      cdpHost?: string;
      cdpPort?: number;
      restartDiscord?: boolean;
      json?: boolean;
    }) => {
      const createClient = dependencies.createClient ?? createDiscordApiClient;
      const client = await createClient(clientOptions(options));
      try {
        const guild = await resolveGuildTarget(client, options.guild);
        const rows = await listChannelsWithOptionalThreads(client, guild.id, options.threads === true);
        if (options.json === true) {
          printJson(writeLine, rows);
        } else {
          for (const row of rows) {
            const prefix = row.kind === 'thread' ? '  ↳ thread' : 'channel';
            writeLine(`${prefix}\t${row.name}\t${row.id}`);
          }
        }
      } finally {
        await client.close();
      }
    });

  program
    .command('crawl')
    .description('Crawl a channel, download media, and export Markdown/JSON')
    .option('--guild <name-or-id>', 'guild name or ID')
    .requiredOption('--channel <name-or-id>', 'channel name or ID')
    .requiredOption('--out <dir>', 'output directory')
    .option('--format <format>', 'export format: both, md, or json', exportFormat, 'both')
    .option('--media <mode>', 'media download mode: images, all, or none', mediaMode, 'images')
    .option('--no-threads', 'do not crawl threads')
    .option('--limit <n>', 'maximum number of messages per channel or thread', positiveInteger)
    .option('--after <iso-or-snowflake>', 'only messages after this ISO timestamp or snowflake')
    .option('--before <iso-or-snowflake>', 'only messages before this ISO timestamp or snowflake')
    .option('--resume', 'resume from the output directory checkpoint')
    .option('--media-concurrency <n>', 'parallel media downloads', positiveInteger)
    .option('--cdp-host <host>', 'CDP host')
    .option('--cdp-port <port>', 'CDP port', portNumber)
    .option('--restart-discord', 'restart Discord with the remote debugging port enabled')
    .action(async (options: {
      guild?: string;
      channel: string;
      out: string;
      format: ExportFormat;
      media: MediaMode;
      threads?: boolean;
      limit?: number;
      after?: string;
      before?: string;
      resume?: boolean;
      mediaConcurrency?: number;
      cdpHost?: string;
      cdpPort?: number;
      restartDiscord?: boolean;
    }) => {
      const createClient = dependencies.createClient ?? createDiscordApiClient;
      const crawl = dependencies.crawlChannel ?? crawlChannel;
      const client = await createClient(clientOptions(options));
      try {
        const crawlOptions: CrawlOptions = {
          channel: options.channel,
          outputDir: options.out,
          format: options.format,
          media: options.media,
          includeThreads: options.threads !== false,
          resume: options.resume === true,
          mediaConcurrency: options.mediaConcurrency ?? 4,
        };
        if (options.guild !== undefined) {
          crawlOptions.guild = options.guild;
        }
        if (options.limit !== undefined) {
          crawlOptions.limit = options.limit;
        }
        if (options.after !== undefined) {
          crawlOptions.after = options.after;
        }
        if (options.before !== undefined) {
          crawlOptions.before = options.before;
        }

        const bundle = await crawl(client, crawlOptions);
        const written: string[] = [];
        if (options.format === 'json' || options.format === 'both') {
          written.push(await writeJsonExport(bundle, options.out));
        }
        if (options.format === 'md' || options.format === 'both') {
          written.push(...await writeMarkdownExport(bundle, options.out));
        }
        writeLine(`Crawled ${bundle.messageCount} channel messages and ${bundle.threads.length} threads.`);
        writeLine(`Media downloaded: ${bundle.mediaDownloaded}; failed: ${bundle.mediaFailed}.`);
        for (const file of written) {
          writeLine(`Wrote ${file}`);
        }
      } finally {
        await client.close();
      }
    });

  program
    .command('ui')
    .description('Run the local browser UI backed by the Discord crawler API')
    .option('--port <port>', 'UI port', portNumber, 41830)
    .option('--out-root <dir>', 'export root directory', './output')
    .option('--cdp-host <host>', 'CDP host')
    .option('--cdp-port <port>', 'CDP port', portNumber)
    .option('--no-open', 'do not open the UI in a browser')
    .action(async (options: {
      port: number;
      outRoot: string;
      cdpHost?: string;
      cdpPort?: number;
      open?: boolean;
    }) => {
      const startUiServer = dependencies.startUiServer ?? startLocalUiServer;
      const serverOptions: UiServerOptions = {
        port: options.port,
        outRoot: options.outRoot,
      };
      if (options.cdpHost !== undefined) {
        serverOptions.cdpHost = options.cdpHost;
      }
      if (options.cdpPort !== undefined) {
        serverOptions.cdpPort = options.cdpPort;
      }
      if (dependencies.createClient !== undefined) {
        serverOptions.createClient = dependencies.createClient;
      }
      if (dependencies.runDoctor !== undefined) {
        serverOptions.runDoctor = dependencies.runDoctor;
      }
      if (dependencies.crawlChannel !== undefined) {
        serverOptions.crawlChannel = dependencies.crawlChannel;
      }

      const handle = await startUiServer(serverOptions);
      registerUiShutdown(handle);
      writeLine(`Discord Crawler UI listening at ${handle.url}`);
      if (options.open !== false) {
        const opener = dependencies.openBrowser ?? openBrowser;
        await Promise.resolve(opener(handle.url)).catch(() => undefined);
      }
    });

  return program;
}

export async function runCli(
  argv: readonly string[] = process.argv,
  dependencies: CliDependencies = {},
): Promise<void> {
  process.exitCode = 0;
  const program = createProgram(dependencies);
  try {
    await program.parseAsync([...argv]);
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode === 0 ? 0 : error.exitCode || 1;
      return;
    }
    const stderr = dependencies.stderr ?? defaultStderr;
    stderr(`${redactSensitiveText(errorMessage(error))}\n`);
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(resolvePath(invokedPath)).href) {
  void runCli(process.argv);
}
