export const REDACTED_VALUE = '[REDACTED]';

const DISCORD_TOKEN_PATTERN = /(?<![A-Za-z0-9_-])(?:mfa\.[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})(?![A-Za-z0-9_-])/g;
const COOKIE_HEADER_PATTERN = /((?:^|[^A-Za-z0-9_-])["']?(?:cookie|set-cookie)["']?\s*[:=]\s*["']?)[^\r\n"&'\]}]*/gi;
const SENSITIVE_HEADER_PATTERN = /((?:^|[^A-Za-z0-9_-])["']?(?:authorization|x-[a-z0-9_-]+)["']?\s*[:=]\s*["']?)(?:(?:bearer|bot)\s+)?[^\s,;&\r\n"'\]}]+/gi;

export function redactSensitiveText(input: string, extraSecrets?: Iterable<string>): string {
  let result = input
    .replace(COOKIE_HEADER_PATTERN, `$1${REDACTED_VALUE}`)
    .replace(SENSITIVE_HEADER_PATTERN, `$1${REDACTED_VALUE}`)
    .replace(DISCORD_TOKEN_PATTERN, REDACTED_VALUE);

  if (extraSecrets !== undefined) {
    const secrets = [...extraSecrets].filter((secret) => secret.length > 0).sort((a, b) => b.length - a.length);
    for (const secret of secrets) {
      result = result.split(secret).join(REDACTED_VALUE);
    }
  }

  return result;
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const redacted: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lowerName = name.toLowerCase();
    redacted[name] = lowerName === 'authorization' || lowerName === 'cookie' || lowerName === 'set-cookie' || lowerName.startsWith('x-')
      ? REDACTED_VALUE
      : value;
  }
  return redacted;
}

export class DiscordCrawlerError<Code extends string = string> extends Error {
  readonly code: Code;
  override readonly cause?: unknown;

  constructor(code: Code, message: string, options: ErrorOptions = {}) {
    super(redactSensitiveText(message));
    this.name = new.target.name;
    this.code = code;
    this.cause = options.cause;
  }

  toJSON(): { name: string; code: string; message: string } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
    };
  }
}

export type CdpConnectionErrorCode = 'CDP_UNREACHABLE' | 'CDP_TARGET_NOT_FOUND' | 'DISCORD_RESTART_FAILED';

export class CdpConnectionError extends DiscordCrawlerError<CdpConnectionErrorCode> {
  constructor(code: CdpConnectionErrorCode, message: string, options: ErrorOptions = {}) {
    super(code, message, options);
  }
}

export type AuthCaptureErrorCode = 'AUTH_TIMEOUT' | 'AUTH_MISSING';

export class AuthCaptureError extends DiscordCrawlerError<AuthCaptureErrorCode> {
  constructor(code: AuthCaptureErrorCode, message: string, options: ErrorOptions = {}) {
    super(code, message, options);
  }
}

export type DiscordApiErrorCode = 'API_HTTP_ERROR' | 'API_RATE_LIMITED' | 'API_FORBIDDEN';

export interface DiscordApiErrorOptions extends ErrorOptions {
  status?: number;
  retryAfterMs?: number;
}

export class DiscordApiError extends DiscordCrawlerError<DiscordApiErrorCode> {
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(code: DiscordApiErrorCode, message: string, options: DiscordApiErrorOptions = {}) {
    super(code, message, options);
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export type TargetResolutionErrorCode = 'GUILD_NOT_FOUND' | 'CHANNEL_NOT_FOUND' | 'AMBIGUOUS_TARGET';

export class TargetResolutionError extends DiscordCrawlerError<TargetResolutionErrorCode> {
  constructor(code: TargetResolutionErrorCode, message: string, options: ErrorOptions = {}) {
    super(code, message, options);
  }
}
