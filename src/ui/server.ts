import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DiscordApiError, redactSensitiveText } from '../shared/errors.ts';
import type {
  CreateClientOptions,
  DiscordApiClient,
  DiscordChannel,
  DiscordThread,
  DoctorOptions,
  ExportFormat,
  MediaMode,
} from '../shared/types.ts';
import { createDiscordApiClient, runDoctor as runCoreDoctor } from '../core/index.ts';
import { CrawlJobManager, CrawlJobManagerError } from './crawl-manager.ts';
import {
  ExportStoreError,
  listExports,
  readExportBundle,
  readExportJsonRaw,
  readExportMarkdown,
  readExportMedia,
} from './exports-store.ts';
import type {
  CrawlJobSummary,
  CrawlProgressEvent,
  UiCrawlRequest,
  UiServerHandle,
  UiServerOptions,
} from './types.ts';

export interface StartedUiServer extends UiServerHandle {
  server: Server;
  outRoot: string;
  crawlManager: CrawlJobManager;
}

const DEFAULT_UI_PORT = 41830;
const MAX_JSON_BODY_BYTES = 64 * 1024;

class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function tcpListenPort(server: Server): number | undefined {
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : undefined;
}

function hasErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function isMissingPathError(error: unknown): boolean {
  return hasErrorCode(error, 'ENOENT') || hasErrorCode(error, 'ENOTDIR');
}

function pathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function redactedMessage(error: unknown): string {
  return redactSensitiveText(error instanceof Error ? error.message : String(error));
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(`${JSON.stringify(value)}\n`);
}

function errorCode(error: unknown): string {
  if (error instanceof HttpError) {
    return error.code;
  }
  if (error instanceof ExportStoreError || error instanceof CrawlJobManagerError) {
    return error.code;
  }
  return 'INTERNAL_ERROR';
}

function errorStatus(error: unknown): number {
  if (error instanceof HttpError) {
    return error.status;
  }
  if (error instanceof ExportStoreError) {
    if (error.code === 'INVALID_EXPORT_ID' || error.code === 'INVALID_MEDIA_FILENAME') {
      return 400;
    }
    return 404;
  }
  if (error instanceof CrawlJobManagerError) {
    return error.code === 'JOB_NOT_FOUND' ? 404 : 409;
  }
  return 500;
}

function sendApiError(response: ServerResponse, error: unknown): void {
  const status = errorStatus(error);
  sendJson(response, status, {
    error: {
      code: errorCode(error),
      message: redactedMessage(error),
    },
  });
}

function assertMethod(request: IncomingMessage, method: string): void {
  if (request.method !== method) {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', `Expected ${method}.`);
  }
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'JSON request body exceeds 64 KiB.');
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
}

function validLoopbackHost(host: string, port: number): boolean {
  const normalized = host.toLowerCase();
  const candidates = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
  ]);
  if (port === 80) {
    candidates.add('127.0.0.1');
    candidates.add('localhost');
  }
  return candidates.has(normalized);
}

function validLoopbackOrigin(origin: string, port: number): boolean {
  const candidates = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);
  if (port === 80) {
    candidates.add('http://127.0.0.1');
    candidates.add('http://localhost');
  }
  return candidates.has(origin);
}

function assertPostAllowed(request: IncomingMessage, port: number): void {
  const host = request.headers.host;
  if (host === undefined || !validLoopbackHost(host, port)) {
    throw new HttpError(403, 'FORBIDDEN_HOST', 'POST requests must use the loopback Host header.');
  }
  const origin = request.headers.origin;
  if (origin !== undefined && !validLoopbackOrigin(origin, port)) {
    throw new HttpError(403, 'FORBIDDEN_ORIGIN', 'POST request Origin is not allowed.');
  }
}

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'URL path contains invalid percent encoding.');
  }
}

function pathSegments(url: URL): string[] {
  return url.pathname.split('/').filter((segment) => segment !== '').map(decodePathSegment);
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

interface RequestContext {
  port: number;
  outRoot: string;
  publicDir: string;
  crawlManager: CrawlJobManager;
  createClient: (options?: CreateClientOptions) => Promise<DiscordApiClient>;
  runDoctor: (options?: DoctorOptions) => ReturnType<typeof runCoreDoctor>;
  cdpHost?: string;
  cdpPort?: number;
}

function doctorOptions(context: RequestContext, restart?: boolean): DoctorOptions {
  const options: DoctorOptions = {};
  if (context.cdpHost !== undefined) {
    options.host = context.cdpHost;
  }
  if (context.cdpPort !== undefined) {
    options.port = context.cdpPort;
  }
  if (restart === true) {
    options.restart = true;
  }
  return options;
}

function clientOptions(context: RequestContext): CreateClientOptions {
  const options: CreateClientOptions = {};
  if (context.cdpHost !== undefined) {
    options.host = context.cdpHost;
  }
  if (context.cdpPort !== undefined) {
    options.port = context.cdpPort;
  }
  return options;
}

async function withClient<T>(
  context: RequestContext,
  operation: (client: DiscordApiClient) => Promise<T>,
): Promise<T> {
  const client = await context.createClient(clientOptions(context));
  try {
    return await operation(client);
  } finally {
    await client.close();
  }
}

async function listChannelsWithThreads(
  client: DiscordApiClient,
  guildId: string,
  includeThreads: boolean,
): Promise<{ channels: DiscordChannel[]; threads: DiscordThread[] }> {
  const channels = await client.listGuildChannels(guildId);
  if (!includeThreads) {
    return { channels, threads: [] };
  }

  const seen = new Set<string>();
  const threads: DiscordThread[] = [];
  const addThread = (thread: DiscordThread): void => {
    if (!seen.has(thread.id)) {
      seen.add(thread.id);
      threads.push(thread);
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
  return { channels, threads };
}

function invalidCrawlRequest(message: string): HttpError {
  return new HttpError(400, 'INVALID_CRAWL_REQUEST', message);
}

function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidCrawlRequest(`Field "${key}" must be a non-empty string.`);
  }
  return value;
}

function optionalBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  const value = body[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw invalidCrawlRequest(`Field "${key}" must be a boolean.`);
  }
  return value;
}

function optionalPositiveInteger(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isSafeInteger(value) || typeof value !== 'number' || value <= 0) {
    throw invalidCrawlRequest(`Field "${key}" must be a positive integer.`);
  }
  return value;
}

function optionalExportFormat(body: Record<string, unknown>): ExportFormat | undefined {
  const value = body.format;
  if (value === undefined) {
    return undefined;
  }
  if (value === 'both' || value === 'md' || value === 'json') {
    return value;
  }
  throw invalidCrawlRequest('Field "format" must be one of both, md, json.');
}

function optionalMediaMode(body: Record<string, unknown>): MediaMode | undefined {
  const value = body.media;
  if (value === undefined) {
    return undefined;
  }
  if (value === 'images' || value === 'all' || value === 'none') {
    return value;
  }
  throw invalidCrawlRequest('Field "media" must be one of images, all, none.');
}

function parseCrawlRequest(value: unknown): UiCrawlRequest {
  if (!isRecord(value)) {
    throw invalidCrawlRequest('Crawl request body must be a JSON object.');
  }
  const channel = optionalString(value, 'channel');
  if (channel === undefined) {
    throw invalidCrawlRequest('Field "channel" is required.');
  }

  const request: UiCrawlRequest = { channel };
  const guild = optionalString(value, 'guild');
  const outputName = optionalString(value, 'outputName');
  const format = optionalExportFormat(value);
  const media = optionalMediaMode(value);
  const includeThreads = optionalBoolean(value, 'includeThreads');
  const limit = optionalPositiveInteger(value, 'limit');
  const after = optionalString(value, 'after');
  const before = optionalString(value, 'before');
  const resume = optionalBoolean(value, 'resume');
  const mediaConcurrency = optionalPositiveInteger(value, 'mediaConcurrency');
  if (guild !== undefined) {
    request.guild = guild;
  }
  if (outputName !== undefined) {
    request.outputName = outputName;
  }
  if (format !== undefined) {
    request.format = format;
  }
  if (media !== undefined) {
    request.media = media;
  }
  if (includeThreads !== undefined) {
    request.includeThreads = includeThreads;
  }
  if (limit !== undefined) {
    request.limit = limit;
  }
  if (after !== undefined) {
    request.after = after;
  }
  if (before !== undefined) {
    request.before = before;
  }
  if (resume !== undefined) {
    request.resume = resume;
  }
  if (mediaConcurrency !== undefined) {
    request.mediaConcurrency = mediaConcurrency;
  }
  return request;
}

function eventFromSummary(summary: CrawlJobSummary): CrawlProgressEvent {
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

function writeSseEvent(response: ServerResponse, event: CrawlProgressEvent): void {
  response.write(`event: progress\ndata: ${JSON.stringify(event)}\n\n`);
}

function serveJobEvents(response: ServerResponse, context: RequestContext, jobId: string): void {
  const summary = context.crawlManager.getJob(jobId);
  if (summary === undefined) {
    throw new CrawlJobManagerError('JOB_NOT_FOUND', `Crawl job "${jobId}" was not found.`);
  }

  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-content-type-options': 'nosniff',
  });
  writeSseEvent(response, eventFromSummary(summary));

  if (summary.status === 'completed' || summary.status === 'failed' || summary.status === 'cancelled') {
    response.end();
    return;
  }

  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed && !response.writableEnded && !response.destroyed) {
      response.write(': heartbeat\n\n');
    }
  }, 15_000);
  heartbeat.unref();

  const cleanup = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    response.off('close', cleanup);
  };
  const unsubscribe = context.crawlManager.subscribe(jobId, (event) => {
    if (closed || response.writableEnded || response.destroyed) {
      return;
    }
    writeSseEvent(response, event);
    if (event.status === 'completed' || event.status === 'failed' || event.status === 'cancelled') {
      cleanup();
      response.end();
    }
  });
  response.on('close', cleanup);
}

async function handleApiRequest(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: RequestContext,
): Promise<void> {
  const segments = pathSegments(url).slice(1);

  if (segments.length === 1 && segments[0] === 'doctor') {
    assertMethod(request, 'GET');
    sendJson(response, 200, await context.runDoctor(doctorOptions(context)));
    return;
  }

  if (segments.length === 2 && segments[0] === 'doctor' && segments[1] === 'restart') {
    assertMethod(request, 'POST');
    assertPostAllowed(request, context.port);
    const body = await readJsonBody(request);
    if (!isRecord(body) || body.confirm !== true) {
      throw new HttpError(400, 'CONFIRMATION_REQUIRED', 'Restart requires a JSON body with "confirm": true.');
    }
    sendJson(response, 200, await context.runDoctor(doctorOptions(context, true)));
    return;
  }

  if (segments.length === 1 && segments[0] === 'guilds') {
    assertMethod(request, 'GET');
    const guilds = await withClient(context, (client) => client.listGuilds());
    sendJson(response, 200, { guilds });
    return;
  }

  if (segments.length === 3 && segments[0] === 'guilds' && segments[2] === 'channels') {
    assertMethod(request, 'GET');
    const guildId = segments[1];
    if (guildId === undefined || guildId === '') {
      throw new HttpError(400, 'INVALID_GUILD', 'Guild ID is required.');
    }
    const result = await withClient(
      context,
      (client) => listChannelsWithThreads(client, guildId, url.searchParams.get('threads') === '1'),
    );
    sendJson(response, 200, result);
    return;
  }

  if (segments.length === 1 && segments[0] === 'dms') {
    assertMethod(request, 'GET');
    const channels = await withClient(context, (client) => client.listDmChannels());
    sendJson(response, 200, { channels });
    return;
  }

  if (segments.length === 1 && segments[0] === 'crawl') {
    assertMethod(request, 'POST');
    assertPostAllowed(request, context.port);
    const crawlRequest = parseCrawlRequest(await readJsonBody(request));
    const job = context.crawlManager.startJob(crawlRequest);
    sendJson(response, 202, { job });
    return;
  }

  if (segments.length === 2 && segments[0] === 'crawl' && segments[1] === 'jobs') {
    assertMethod(request, 'GET');
    sendJson(response, 200, { jobs: context.crawlManager.listJobs() });
    return;
  }

  if (segments.length === 3 && segments[0] === 'crawl' && segments[1] === 'jobs') {
    assertMethod(request, 'GET');
    const jobId = segments[2];
    if (jobId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    const job = context.crawlManager.getJob(jobId);
    if (job === undefined) {
      throw new CrawlJobManagerError('JOB_NOT_FOUND', `Crawl job "${jobId}" was not found.`);
    }
    sendJson(response, 200, { job });
    return;
  }

  if (segments.length === 4 && segments[0] === 'crawl' && segments[1] === 'jobs' && segments[3] === 'cancel') {
    assertMethod(request, 'POST');
    assertPostAllowed(request, context.port);
    const jobId = segments[2];
    if (jobId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    sendJson(response, 200, { job: context.crawlManager.cancelJob(jobId) });
    return;
  }

  if (segments.length === 4 && segments[0] === 'crawl' && segments[1] === 'jobs' && segments[3] === 'events') {
    assertMethod(request, 'GET');
    const jobId = segments[2];
    if (jobId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    serveJobEvents(response, context, jobId);
    return;
  }

  if (segments.length === 1 && segments[0] === 'exports') {
    assertMethod(request, 'GET');
    sendJson(response, 200, {
      outRoot: context.outRoot,
      exports: await listExports(context.outRoot),
    });
    return;
  }

  if (segments.length === 2 && segments[0] === 'exports') {
    assertMethod(request, 'GET');
    const exportId = segments[1];
    if (exportId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    sendJson(response, 200, await readExportBundle(context.outRoot, exportId));
    return;
  }

  if (segments.length === 3 && segments[0] === 'exports' && segments[2] === 'markdown') {
    assertMethod(request, 'GET');
    const exportId = segments[1];
    if (exportId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    const markdown = await readExportMarkdown(context.outRoot, exportId);
    const headers: Record<string, string> = {
      'content-type': 'text/markdown; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    };
    if (url.searchParams.get('download') === '1') {
      headers['content-disposition'] = 'attachment; filename="messages.md"';
    }
    response.writeHead(200, headers);
    response.end(markdown);
    return;
  }

  if (segments.length === 3 && segments[0] === 'exports' && segments[2] === 'json') {
    assertMethod(request, 'GET');
    const exportId = segments[1];
    if (exportId === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    const json = await readExportJsonRaw(context.outRoot, exportId);
    const headers: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    };
    if (url.searchParams.get('download') === '1') {
      headers['content-disposition'] = 'attachment; filename="messages.json"';
    }
    response.writeHead(200, headers);
    response.end(json);
    return;
  }

  if (segments.length === 4 && segments[0] === 'exports' && segments[2] === 'media') {
    assertMethod(request, 'GET');
    const exportId = segments[1];
    const filename = segments[3];
    if (exportId === undefined || filename === undefined) {
      throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
    }
    const media = await readExportMedia(context.outRoot, exportId, filename);
    const headers: Record<string, string> = {
      'content-type': media.contentType,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    };
    if (!media.isSafeRasterImage) {
      headers['content-security-policy'] = 'sandbox';
    }
    response.writeHead(200, headers);
    response.end(media.buffer);
    return;
  }

  throw new HttpError(404, 'NOT_FOUND', 'API route was not found.');
}

const STATIC_CONTENT_TYPES = new Map<string, string>([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
]);

async function resolveStaticFile(publicDir: string, pathname: string): Promise<string> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'INVALID_PATH', 'URL path contains invalid percent encoding.');
  }
  if (decoded.includes('\0')) {
    throw new HttpError(404, 'NOT_FOUND', 'Static asset was not found.');
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const root = path.resolve(publicDir);
  const candidate = path.resolve(root, relative);
  if (!pathInside(root, candidate)) {
    throw new HttpError(404, 'NOT_FOUND', 'Static asset was not found.');
  }

  let realRoot: string;
  let realCandidate: string;
  try {
    [realRoot, realCandidate] = await Promise.all([realpath(root), realpath(candidate)]);
  } catch (error) {
    if (isMissingPathError(error)) {
      throw new HttpError(404, 'NOT_FOUND', 'Static asset was not found.');
    }
    throw error;
  }
  if (!pathInside(realRoot, realCandidate)) {
    throw new HttpError(404, 'NOT_FOUND', 'Static asset was not found.');
  }
  return realCandidate;
}

async function serveStaticAsset(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  publicDir: string,
): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Expected GET or HEAD.');
  }
  const filename = await resolveStaticFile(publicDir, url.pathname);
  const entry = await stat(filename);
  if (!entry.isFile()) {
    throw new HttpError(404, 'NOT_FOUND', 'Static asset was not found.');
  }
  const contentType = STATIC_CONTENT_TYPES.get(path.extname(filename).toLowerCase()) ?? 'application/octet-stream';
  response.writeHead(200, {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  response.end(await readFile(filename));
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  context: RequestContext,
): Promise<void> {
  try {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      await handleApiRequest(request, response, url, context);
      return;
    }
    await serveStaticAsset(request, response, url, context.publicDir);
  } catch (error) {
    if (!response.headersSent) {
      sendApiError(response, error);
      return;
    }
    if (!response.writableEnded) {
      response.end();
    }
  }
}

export async function startUiServer(options: UiServerOptions = {}): Promise<StartedUiServer> {
  const requestedPort = options.port ?? DEFAULT_UI_PORT;
  if (!Number.isSafeInteger(requestedPort) || requestedPort < 0 || requestedPort > 65_535) {
    throw new HttpError(400, 'INVALID_PORT', 'UI port must be an integer between 0 and 65535.');
  }

  const outRoot = path.resolve(options.outRoot ?? './output');
  const publicDir = path.resolve(options.publicDir ?? fileURLToPath(new URL('./public', import.meta.url)));
  const crawlManager = new CrawlJobManager({
    outRoot,
    cdpHost: options.cdpHost,
    cdpPort: options.cdpPort,
    createClient: options.createClient,
    crawlChannel: options.crawlChannel,
    writeJsonExport: options.writeJsonExport,
    writeMarkdownExport: options.writeMarkdownExport,
  });
  const createClient = options.createClient ?? createDiscordApiClient;
  const runDoctor = options.runDoctor ?? runCoreDoctor;

  const server = createServer((request, response) => {
    const context: RequestContext = {
      port: tcpListenPort(server) ?? requestedPort,
      outRoot,
      publicDir,
      crawlManager,
      createClient,
      runDoctor,
      cdpHost: options.cdpHost,
      cdpPort: options.cdpPort,
    };
    void handleRequest(request, response, context);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(requestedPort, '127.0.0.1', () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const boundPort = tcpListenPort(server);
  if (boundPort === undefined) {
    throw new Error('UI server did not bind to a TCP port.');
  }

  let closePromise: Promise<void> | undefined;
  const close = async (): Promise<void> => {
    closePromise ??= (async () => {
      const managerClose = crawlManager.close();
      const httpClose = new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => {
          if (error !== undefined) {
            rejectClose(error);
          } else {
            resolveClose();
          }
        });
        server.closeAllConnections();
      });
      const [managerCloseResult, httpCloseResult] = await Promise.allSettled([managerClose, httpClose]);
      if (httpCloseResult.status === 'rejected') {
        throw httpCloseResult.reason;
      }
      if (managerCloseResult.status === 'rejected') {
        throw managerCloseResult.reason;
      }
    })();
    return closePromise;
  };

  return {
    server,
    crawlManager,
    outRoot,
    host: '127.0.0.1',
    port: boundPort,
    url: `http://127.0.0.1:${boundPort}`,
    close,
  };
}
