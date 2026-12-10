import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { readFile } from 'node:fs/promises';
import { connect as connectTcp, isIP } from 'node:net';
import { promisify } from 'node:util';
import CDP from 'chrome-remote-interface';
import {
  AuthCaptureError,
  CdpConnectionError,
  DiscordApiError,
  redactSensitiveText,
} from '../shared/errors.ts';
import {
  DEFAULT_CDP_PORT,
  type CdpOptions,
  type RawApiResponse,
} from '../shared/types.ts';

const DEFAULT_AUTH_TIMEOUT_MS = 30_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_TCP_PROBE_TIMEOUT_MS = 1_000;
const DEFAULT_PASSIVE_SIGNAL_INTERVAL_MS = 4_000;

export interface CdpTargetDescriptor {
  id: string;
  type: string;
  title: string;
  url: string;
  webSocketDebuggerUrl?: string;
  description?: string;
  devtoolsFrontendUrl?: string;
}

export interface CdpEvaluateResult {
  result?: {
    type?: string;
    value?: unknown;
    description?: string;
  };
  exceptionDetails?: {
    text?: string;
    exception?: {
      description?: string;
    };
  };
}

export interface CdpSession {
  close(): Promise<void>;
  onNetworkRequestWillBeSent(listener: (params: unknown) => void): unknown;
  Network: {
    enable(): Promise<unknown>;
  };
  Runtime: {
    evaluate(params: {
      expression: string;
      awaitPromise: boolean;
      returnByValue: boolean;
    }): Promise<CdpEvaluateResult>;
  };
}

export interface CdpTransport {
  listTargets(input: { host: string; port: number }): Promise<CdpTargetDescriptor[]>;
  connect(input: { host: string; port: number; target: CdpTargetDescriptor }): Promise<CdpSession>;
}

export type TextFileReader = (path: string) => Promise<string>;
export type ExecFileRunner = (command: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;
export type CdpProbe = (host: string, port: number) => Promise<boolean>;
export type LookupHostResult = string | { address: string };
export type LookupHost = (host: string) => Promise<LookupHostResult>;

export interface HostResolutionDependencies {
  env?: Record<string, string | undefined>;
  probeHost?: CdpProbe;
  lookupHost?: LookupHost;
  isWsl?: () => boolean | Promise<boolean>;
  readFile?: TextFileReader;
  execFile?: ExecFileRunner;
}

export interface HostResolution {
  host: string;
  source: 'explicit' | 'localhost' | 'wsl-windows-host' | 'unresolved';
  attemptedHosts: string[];
}

export interface ConnectDependencies extends HostResolutionDependencies {
  transport?: CdpTransport;
}

const execFileAsync = promisify(execFile);

const defaultExecFileRunner: ExecFileRunner = async (command, args) => {
  const result = await execFileAsync(command, args);
  return {
    stdout: String(result.stdout),
    stderr: String(result.stderr),
  };
};

const defaultTextFileReader: TextFileReader = async (path) => readFile(path, 'utf8');

const defaultLookupHost: LookupHost = async (host) => lookup(host);

export type CdpHostKind = 'localhost' | 'ipv4' | 'ipv6' | 'hostname';

export function normalizeCdpHostInput(host: string): string {
  const trimmed = host.trim();
  if (trimmed.length > 2 && trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function classifyCdpHost(host: string): CdpHostKind {
  const normalized = normalizeCdpHostInput(host);
  if (normalized.toLowerCase() === 'localhost') {
    return 'localhost';
  }
  const ipVersion = isIP(normalized);
  if (ipVersion === 4) {
    return 'ipv4';
  }
  if (ipVersion === 6) {
    return 'ipv6';
  }
  return 'hostname';
}

export function formatCdpHostForUrl(host: string): string {
  const normalized = normalizeCdpHostInput(host);
  return isIP(normalized) === 6 ? `[${normalized}]` : normalized;
}

export async function probeTcpEndpoint(host: string, port: number, timeoutMs = DEFAULT_TCP_PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = connectTcp({ host, port });
    const finish = (reachable: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export function parseProcNetRouteGateways(content: string): string[] {
  const gateways: string[] = [];
  for (const line of content.split(/\r?\n/).slice(1)) {
    const fields = line.trim().split(/\s+/);
    const destination = fields[1];
    const gatewayHex = fields[2];
    if (destination !== '00000000' || gatewayHex === undefined || !/^[0-9A-Fa-f]{8}$/.test(gatewayHex)) {
      continue;
    }
    const value = Number.parseInt(gatewayHex, 16);
    gateways.push(`${value & 255}.${(value >>> 8) & 255}.${(value >>> 16) & 255}.${(value >>> 24) & 255}`);
  }
  return gateways;
}

export function parseDefaultRouteGateways(content: string): string[] {
  const gateways: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields[0] !== 'default') {
      continue;
    }
    const viaIndex = fields.indexOf('via');
    const gateway = viaIndex >= 0 ? fields[viaIndex + 1] : undefined;
    if (gateway !== undefined) {
      gateways.push(gateway);
    }
  }
  return gateways;
}

export function parseResolvConfNameservers(content: string): string[] {
  const nameservers: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields[0] === 'nameserver' && fields[1] !== undefined) {
      nameservers.push(fields[1]);
    }
  }
  return nameservers;
}

function isUsableHostAddress(candidate: string): boolean {
  return isIP(candidate) !== 0 && !candidate.startsWith('127.') && candidate !== '::1' && candidate !== '0.0.0.0';
}

function uniqueHosts(candidates: string[]): string[] {
  return [...new Set(candidates.filter(isUsableHostAddress))];
}

export async function detectWindowsHostCandidates(deps: Pick<HostResolutionDependencies, 'readFile' | 'execFile'> = {}): Promise<string[]> {
  const readText = deps.readFile ?? defaultTextFileReader;
  const runExecFile = deps.execFile ?? defaultExecFileRunner;
  const candidates: string[] = [];

  try {
    const route = await runExecFile('ip', ['route', 'show', 'default']);
    candidates.push(...parseDefaultRouteGateways(route.stdout));
  } catch {
  }

  try {
    candidates.push(...parseProcNetRouteGateways(await readText('/proc/net/route')));
  } catch {
  }

  try {
    candidates.push(...parseResolvConfNameservers(await readText('/etc/resolv.conf')));
  } catch {
  }

  return uniqueHosts(candidates);
}

export async function isWslEnvironment(readText: TextFileReader = defaultTextFileReader): Promise<boolean> {
  try {
    return /microsoft|wsl/i.test(await readText('/proc/version'));
  } catch {
    return false;
  }
}

export async function resolveCdpHost(options: CdpOptions = {}, deps: HostResolutionDependencies = {}): Promise<HostResolution> {
  const port = options.port ?? DEFAULT_CDP_PORT;
  const env = deps.env ?? process.env;
  const explicitHost = options.host ?? env.DISCORD_CDP_HOST;
  if (explicitHost !== undefined && explicitHost.trim() !== '') {
    const inputHost = normalizeCdpHostInput(explicitHost);
    const hostKind = classifyCdpHost(inputHost);
    let host = hostKind === 'localhost' ? 'localhost' : inputHost;
    if (hostKind === 'hostname') {
      const lookupResult = await (deps.lookupHost ?? defaultLookupHost)(inputHost);
      host = normalizeCdpHostInput(typeof lookupResult === 'string' ? lookupResult : lookupResult.address);
    }
    return {
      host,
      source: 'explicit',
      attemptedHosts: host === inputHost ? [inputHost] : [inputHost, host],
    };
  }

  const probeHost = deps.probeHost ?? probeTcpEndpoint;
  const attemptedHosts = ['127.0.0.1'];
  if (await probeHost('127.0.0.1', port)) {
    return { host: '127.0.0.1', source: 'localhost', attemptedHosts };
  }

  const wsl = deps.isWsl !== undefined ? await deps.isWsl() : await isWslEnvironment(deps.readFile ?? defaultTextFileReader);
  if (wsl) {
    const candidates = await detectWindowsHostCandidates(deps);
    for (const candidate of candidates) {
      attemptedHosts.push(candidate);
      if (await probeHost(candidate, port)) {
        return { host: candidate, source: 'wsl-windows-host', attemptedHosts };
      }
    }
  }

  return { host: '127.0.0.1', source: 'unresolved', attemptedHosts };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDiscordPageUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.hostname === 'discord.com'
      || url.hostname.endsWith('.discord.com')
      || url.hostname === 'discordapp.com'
      || url.hostname.endsWith('.discordapp.com');
  } catch {
    return false;
  }
}

export type ConnectableCdpTarget = CdpTargetDescriptor & { webSocketDebuggerUrl: string };

export function selectDiscordTarget(targets: CdpTargetDescriptor[]): ConnectableCdpTarget | undefined {
  return targets.find((target): target is ConnectableCdpTarget => (
    target.type === 'page'
    && typeof target.webSocketDebuggerUrl === 'string'
    && target.webSocketDebuggerUrl.length > 0
    && isDiscordPageUrl(target.url)
    && !target.url.startsWith('devtools://')
    && !target.url.startsWith('chrome-extension://')
    && target.url !== 'about:blank'
  ));
}

export function normalizeWebSocketUrl(webSocketUrl: string, host: string, port: number): string {
  try {
    const url = new URL(webSocketUrl);
    url.hostname = formatCdpHostForUrl(host);
    url.port = String(port);
    return url.toString();
  } catch {
    return webSocketUrl;
  }
}

export class ChromeRemoteInterfaceTransport implements CdpTransport {
  async listTargets(input: { host: string; port: number }): Promise<CdpTargetDescriptor[]> {
    return CDP.List({ host: input.host, port: input.port });
  }

  async connect(input: { host: string; port: number; target: CdpTargetDescriptor }): Promise<CdpSession> {
    if (input.target.webSocketDebuggerUrl === undefined) {
      throw new Error('Selected Discord target does not expose a WebSocket debugger URL.');
    }
    const targetUrl = normalizeWebSocketUrl(input.target.webSocketDebuggerUrl, input.host, input.port);
    const client = await CDP({
      host: input.host,
      port: input.port,
      target: targetUrl,
    });

    return {
      close: async () => client.close(),
      onNetworkRequestWillBeSent: (listener) => client.Network.requestWillBeSent((params) => listener(params)),
      Network: {
        enable: async () => client.Network.enable(),
      },
      Runtime: {
        evaluate: async (params) => client.Runtime.evaluate(params),
      },
    };
  }
}

function isDiscordApiUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return isDiscordPageUrl(rawUrl) && url.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

export function redactErrorText(error: unknown, secretValues: Iterable<string>): string {
  return redactSensitiveText(errorText(error), secretValues);
}

export function sanitizedErrorCause(error: unknown, secretValues: Iterable<string> = []): Error {
  const sanitized = new Error(redactErrorText(error, secretValues));
  if (error instanceof Error) {
    sanitized.name = redactSensitiveText(error.name, secretValues);
    if (typeof error.stack === 'string') {
      sanitized.stack = redactSensitiveText(error.stack, secretValues);
    }
  }
  return sanitized;
}

function cdpUnreachableMessage(host: string, port: number): string {
  return `Không kết nối được Chrome DevTools Protocol tại ${host}:${port}. Hãy khởi động Discord Desktop với --remote-debugging-port=${port} (hoặc dùng doctor --restart / restartDiscordWithDebugPort). Nếu chạy từ WSL2, kiểm tra networking đang ở NAT hay mirrored và trỏ DISCORD_CDP_HOST tới Windows host khi cần; trên Windows có thể chạy trực tiếp tool.`;
}

export class DiscordCdpConnection {
  readonly host: string;
  readonly port: number;
  readonly target: CdpTargetDescriptor;

  readonly #session: CdpSession;
  readonly #requestTimeoutMs: number;
  readonly #authHeaders: Record<string, string> = {};
  readonly #secretValues = new Set<string>();
  readonly #unsubscribeNetworkListener: unknown;
  readonly #authCapturedPromise: Promise<void>;
  #authCapturedResolve: () => void = () => {};
  #passiveSignalTimer: NodeJS.Timeout | undefined;
  #passiveSignalInFlight = false;
  #closed = false;

  constructor(input: {
    session: CdpSession;
    host: string;
    port: number;
    target: CdpTargetDescriptor;
    requestTimeoutMs?: number;
  }) {
    this.#session = input.session;
    this.host = input.host;
    this.port = input.port;
    this.target = input.target;
    this.#requestTimeoutMs = input.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.#authCapturedPromise = new Promise((resolve) => {
      this.#authCapturedResolve = resolve;
    });
    this.#unsubscribeNetworkListener = input.session.onNetworkRequestWillBeSent((params) => {
      this.captureNetworkRequest(params);
    });
  }

  get authCaptured(): boolean {
    return this.#authHeaders.authorization !== undefined;
  }

  async initialize(authTimeoutMs = DEFAULT_AUTH_TIMEOUT_MS, passiveSignalIntervalMs = DEFAULT_PASSIVE_SIGNAL_INTERVAL_MS): Promise<void> {
    let timeout: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        reject(new AuthCaptureError(
          'AUTH_TIMEOUT',
          `Không capture được Authorization sau ${authTimeoutMs}ms. Hãy giữ Discord Desktop mở và tương tác nhẹ với app để Discord phát sinh API request, rồi thử lại.`,
        ));
      }, authTimeoutMs);
    });
    const initializationPromise = (async () => {
      await this.#session.Network.enable();
      if (this.authCaptured) {
        return;
      }

      const initialPassiveSignalPromise = this.triggerPassiveDiscordSignal();
      void initialPassiveSignalPromise.finally(() => {
        if (!this.authCaptured && !this.#closed) {
          this.#startPassiveSignalTimer(passiveSignalIntervalMs);
        }
      });
      await this.#authCapturedPromise;
    })();

    try {
      await Promise.race([initializationPromise, timeoutPromise]);
    } catch (error) {
      const failure = error instanceof AuthCaptureError
        ? error
        : new AuthCaptureError(
          'AUTH_TIMEOUT',
          `Không khởi tạo được capture Authorization trong ${authTimeoutMs}ms. Hãy giữ Discord Desktop mở và thử lại.`,
          { cause: sanitizedErrorCause(error, this.#secretValues) },
        );
      await this.close().catch(() => undefined);
      throw failure;
    } finally {
      this.#stopPassiveSignalTimer();
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  }

  #startPassiveSignalTimer(intervalMs: number): void {
    this.#stopPassiveSignalTimer();
    if (this.#closed || this.authCaptured) {
      return;
    }
    this.#passiveSignalTimer = setInterval(() => {
      if (this.#closed || this.authCaptured) {
        this.#stopPassiveSignalTimer();
        return;
      }
      void this.triggerPassiveDiscordSignal();
    }, intervalMs);
  }

  #stopPassiveSignalTimer(): void {
    if (this.#passiveSignalTimer !== undefined) {
      clearInterval(this.#passiveSignalTimer);
      this.#passiveSignalTimer = undefined;
    }
  }

  async triggerPassiveDiscordSignal(): Promise<void> {
    if (this.#closed || this.#passiveSignalInFlight) {
      return;
    }
    this.#passiveSignalInFlight = true;
    try {
      await this.#session.Runtime.evaluate({
        expression: "window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); true",
        awaitPromise: false,
        returnByValue: true,
      });
    } catch {
    } finally {
      this.#passiveSignalInFlight = false;
    }
  }

  captureNetworkRequest(params: unknown): void {
    if (this.#closed || !isRecord(params) || !isRecord(params.request)) {
      return;
    }
    const request = params.request;
    if (typeof request.url !== 'string' || !isDiscordApiUrl(request.url) || !isRecord(request.headers)) {
      return;
    }

    let capturedAuthorization = false;
    for (const [name, value] of Object.entries(request.headers)) {
      if (typeof value !== 'string' || value.length === 0) {
        continue;
      }
      const lowerName = name.toLowerCase();
      if (lowerName !== 'authorization' && !lowerName.startsWith('x-')) {
        continue;
      }
      this.#authHeaders[lowerName] = value;
      this.#secretValues.add(value);
      if (lowerName === 'authorization') {
        capturedAuthorization = true;
      }
    }

    if (capturedAuthorization) {
      this.#authCapturedResolve();
    }
  }

  async executeApi<T>(path: string, timeoutMs = this.#requestTimeoutMs, method = 'GET'): Promise<RawApiResponse<T>> {
    if (this.#closed) {
      throw new CdpConnectionError('CDP_UNREACHABLE', `CDP session tới Discord tại ${this.host}:${this.port} đã đóng.`);
    }
    if (!path.startsWith('/api/')) {
      throw new DiscordApiError('API_HTTP_ERROR', `Discord API path phải bắt đầu bằng /api/, nhận: ${path}.`);
    }

    if (method !== 'GET') {
      throw new DiscordApiError('API_HTTP_ERROR', `Chỉ hỗ trợ Discord REST read-only bằng GET, nhận method: ${method}.`);
    }

    const headers = this.requiredAuthHeaders();
    const expression = buildInPageFetchExpression({ path, headers, timeoutMs, method });
    const evaluation = await this.evaluateExpression(expression, timeoutMs + 1_000);
    return parseInPageFetchResult<T>(evaluation, this.#secretValues);
  }

  requiredAuthHeaders(): Record<string, string> {
    if (!this.authCaptured) {
      throw new AuthCaptureError('AUTH_MISSING', 'Chưa capture được Authorization trong session CDP hiện tại.');
    }
    return { ...this.#authHeaders };
  }

  async close(): Promise<void> {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    this.#stopPassiveSignalTimer();
    if (typeof this.#unsubscribeNetworkListener === 'function') {
      try {
        this.#unsubscribeNetworkListener();
      } catch {
      }
    }
    this.clearCapturedSecrets();
    await this.#session.close();
  }

  clearCapturedSecrets(): void {
    for (const key of Object.keys(this.#authHeaders)) {
      delete this.#authHeaders[key];
    }
    this.#secretValues.clear();
  }

  async evaluateExpression(expression: string, timeoutMs: number): Promise<CdpEvaluateResult> {
    let timeout: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        reject(new Error(`Runtime.evaluate timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([
        this.#session.Runtime.evaluate({
          expression,
          awaitPromise: true,
          returnByValue: true,
        }),
        timeoutPromise,
      ]);
    } catch (error) {
      throw new DiscordApiError(
        'API_HTTP_ERROR',
        `Runtime.evaluate trong Discord page thất bại: ${redactErrorText(error, this.#secretValues)}`,
        { cause: sanitizedErrorCause(error, this.#secretValues) },
      );
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  }
}

function buildInPageFetchExpression(input: {
  path: string;
  headers: Record<string, string>;
  timeoutMs: number;
  method: string;
}): string {
  return `(async () => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error('Discord API request timed out')), ${JSON.stringify(input.timeoutMs)});
  try {
    const response = await window.fetch(${JSON.stringify(input.path)}, {
      method: ${JSON.stringify(input.method)},
      credentials: 'include',
      headers: ${JSON.stringify(input.headers)},
      signal: controller.signal,
    });
    const text = await response.text();
    let body = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    const responseHeaders = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });
    return { status: response.status, headers: responseHeaders, body };
  } finally {
    clearTimeout(timeout);
  }
})()`;
}

function parseInPageFetchResult<T>(evaluation: CdpEvaluateResult, secretValues: Iterable<string>): RawApiResponse<T> {
  if (evaluation.exceptionDetails !== undefined) {
    const detailText = evaluation.exceptionDetails.exception?.description
      ?? evaluation.exceptionDetails.text
      ?? 'unknown page exception';
    throw new DiscordApiError(
      'API_HTTP_ERROR',
      `Discord page fetch thất bại: ${redactSensitiveText(detailText, secretValues)}`,
    );
  }

  const payload = evaluation.result?.value;
  if (!isRecord(payload) || typeof payload.status !== 'number' || !isRecord(payload.headers)) {
    throw new DiscordApiError('API_HTTP_ERROR', 'Runtime.evaluate không trả về RawApiResponse hợp lệ từ Discord page.');
  }

  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(payload.headers)) {
    if (typeof value === 'string') {
      headers[name.toLowerCase()] = value;
    }
  }

  return {
    status: payload.status,
    headers,
    body: payload.body as T,
  };
}

export async function connectDiscordCdp(options: CdpOptions = {}, deps: ConnectDependencies = {}): Promise<DiscordCdpConnection> {
  const port = options.port ?? DEFAULT_CDP_PORT;
  const transport = deps.transport ?? new ChromeRemoteInterfaceTransport();
  const resolution = await resolveCdpHost({ host: options.host, port }, deps);
  const host = resolution.host;

  let targets: CdpTargetDescriptor[];
  try {
    targets = await transport.listTargets({ host, port });
  } catch (error) {
    throw new CdpConnectionError('CDP_UNREACHABLE', cdpUnreachableMessage(host, port), {
      cause: sanitizedErrorCause(error),
    });
  }

  const target = selectDiscordTarget(targets);
  if (target === undefined) {
    throw new CdpConnectionError(
      'CDP_TARGET_NOT_FOUND',
      `CDP tại ${host}:${port} reachable nhưng không tìm thấy Discord page target hợp lệ (type=page, url discord.com/discordapp.com). Hãy mở Discord Desktop và đăng nhập trước.`,
    );
  }

  const transportTarget: ConnectableCdpTarget = {
    ...target,
    webSocketDebuggerUrl: normalizeWebSocketUrl(target.webSocketDebuggerUrl, host, port),
  };

  let session: CdpSession;
  try {
    session = await transport.connect({ host, port, target: transportTarget });
  } catch (error) {
    throw new CdpConnectionError('CDP_UNREACHABLE', cdpUnreachableMessage(host, port), {
      cause: sanitizedErrorCause(error),
    });
  }

  const connection = new DiscordCdpConnection({
    session,
    host,
    port,
    target,
    requestTimeoutMs: options.requestTimeoutMs,
  });

  try {
    await connection.initialize(options.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS);
  } catch (error) {
    await connection.close().catch(() => undefined);
    throw error;
  }

  return connection;
}
