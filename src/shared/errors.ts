export const REDACTED_VALUE = '[REDACTED]';

const DISCORD_TOKEN_PATTERN = /(?<![A-Za-z0-9_-])(?:mfa\.[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})(?![A-Za-z0-9_-])/g;
const SENSITIVE_KEY_PATTERN = /^(?:authorization|cookie|set-cookie|x-[a-z0-9_-]+)$/i;
const SENSITIVE_HEADER_LINE_PATTERN = /^([ \t]*(?:authorization|cookie|set-cookie|x-[a-z0-9_-]+)[ \t]*:[ \t]*)[^\r\n]*/gim;
const SENSITIVE_ASSIGNMENT_PATTERN = /(^|[^A-Za-z0-9_-])((?:authorization|cookie|set-cookie|x-[a-z0-9_-]+)[ \t]*=(?=[ \t]*[^\s&\r\n"'])[ \t]*)[^\s&\r\n]*/gi;
const MAX_CAUSE_DEPTH = 20;

function isKeyCharacter(character: string | undefined): boolean {
  return character !== undefined && /[A-Za-z0-9_-]/.test(character);
}

function sensitiveKeyLengthAt(input: string, index: number): number | undefined {
  for (const key of ['authorization', 'set-cookie', 'cookie']) {
    if (
      input.slice(index, index + key.length).toLowerCase() === key
      && !isKeyCharacter(input[index + key.length])
    ) {
      return key.length;
    }
  }

  if (input[index]?.toLowerCase() !== 'x' || input[index + 1] !== '-') {
    return undefined;
  }

  let end = index + 2;
  while (end < input.length && isKeyCharacter(input[end])) {
    end += 1;
  }
  return end > index + 2 ? end - index : undefined;
}

function skipWhitespace(input: string, index: number): number {
  let cursor = index;
  while (cursor < input.length && /\s/.test(input[cursor] as string)) {
    cursor += 1;
  }
  return cursor;
}

function isEscapedQuoteAt(input: string, index: number): boolean {
  return input[index] === '\\' && input[index + 1] === '"';
}

function findEscapedJsonValueEnd(input: string, start: number): number {
  let cursor = start;
  while (cursor < input.length) {
    if (input[cursor] !== '\\') {
      cursor += 1;
      continue;
    }

    const slashStart = cursor;
    while (input[cursor] === '\\') {
      cursor += 1;
    }

    if (input[cursor] !== '"') {
      continue;
    }

    const slashCount = cursor - slashStart;
    if (slashCount % 4 === 3) {
      cursor += 1;
      continue;
    }
    if (slashCount % 2 === 1) {
      return cursor - 1;
    }
    cursor += 1;
  }
  return -1;
}

function redactEscapedJsonKeyValues(input: string): string {
  let result = '';
  let index = 0;

  while (index < input.length) {
    if (isEscapedQuoteAt(input, index)) {
      const keyStart = index + 2;
      const keyLength = sensitiveKeyLengthAt(input, keyStart);
      if (keyLength !== undefined) {
        const keyEnd = keyStart + keyLength;
        if (isEscapedQuoteAt(input, keyEnd)) {
          let cursor = skipWhitespace(input, keyEnd + 2);
          if (input[cursor] === ':') {
            cursor = skipWhitespace(input, cursor + 1);
            if (isEscapedQuoteAt(input, cursor)) {
              const valueStart = cursor + 2;
              const valueEnd = findEscapedJsonValueEnd(input, valueStart);
              if (valueEnd !== -1) {
                result += `${input.slice(index, valueStart)}${REDACTED_VALUE}${input.slice(valueEnd, valueEnd + 2)}`;
                index = valueEnd + 2;
                continue;
              }
            }
          }
        }
      }
    }

    result += input[index];
    index += 1;
  }

  return result;
}

function findQuotedValueEnd(input: string, start: number, quote: string): number {
  let cursor = start;
  while (cursor < input.length) {
    if (input[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (input[cursor] === quote) {
      return cursor;
    }
    cursor += 1;
  }
  return -1;
}

function isUnquotedKeyBoundary(input: string, index: number): boolean {
  return index === 0 || !isKeyCharacter(input[index - 1]);
}

function parseQuotedSensitiveValue(input: string, index: number): { valueStart: number; valueEnd: number } | undefined {
  let cursor = index;
  const first = input[index];
  let keyLength: number | undefined;

  if (first === '"' || first === "'") {
    keyLength = sensitiveKeyLengthAt(input, index + 1);
    if (keyLength === undefined || input[index + 1 + keyLength] !== first) {
      return undefined;
    }
    cursor = index + keyLength + 2;
  } else {
    if (!isUnquotedKeyBoundary(input, index)) {
      return undefined;
    }
    keyLength = sensitiveKeyLengthAt(input, index);
    if (keyLength === undefined) {
      return undefined;
    }
    cursor = index + keyLength;
  }

  cursor = skipWhitespace(input, cursor);
  if (input[cursor] !== ':' && input[cursor] !== '=') {
    return undefined;
  }
  cursor = skipWhitespace(input, cursor + 1);

  const quote = input[cursor];
  if (quote !== '"' && quote !== "'") {
    return undefined;
  }

  const valueStart = cursor + 1;
  const valueEnd = findQuotedValueEnd(input, valueStart, quote);
  return valueEnd === -1 ? undefined : { valueStart, valueEnd };
}

function redactQuotedKeyValues(input: string): string {
  let result = '';
  let index = 0;

  while (index < input.length) {
    const parsed = parseQuotedSensitiveValue(input, index);
    if (parsed !== undefined) {
      result += `${input.slice(index, parsed.valueStart)}${REDACTED_VALUE}${input[parsed.valueEnd]}`;
      index = parsed.valueEnd + 1;
      continue;
    }

    result += input[index];
    index += 1;
  }

  return result;
}

function redactKnownSecrets(input: string, extraSecrets?: Iterable<string>): string {
  if (extraSecrets === undefined) {
    return input;
  }

  let result = input;
  const secrets = [...extraSecrets].filter((secret) => secret.length > 0).sort((a, b) => b.length - a.length);
  for (const secret of secrets) {
    result = result.split(secret).join(REDACTED_VALUE);
  }
  return result;
}

export function redactSensitiveText(input: string, extraSecrets?: Iterable<string>): string {
  return redactStructuredSensitiveText(redactKnownSecrets(input, extraSecrets))
    .replace(DISCORD_TOKEN_PATTERN, REDACTED_VALUE);
}

function redactStructuredSensitiveText(input: string): string {
  return redactQuotedKeyValues(redactEscapedJsonKeyValues(input))
    .replace(SENSITIVE_HEADER_LINE_PATTERN, `$1${REDACTED_VALUE}`)
    .replace(SENSITIVE_ASSIGNMENT_PATTERN, `$1$2${REDACTED_VALUE}`);
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const redacted: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    redacted[name] = SENSITIVE_KEY_PATTERN.test(name) ? REDACTED_VALUE : value;
  }
  return redacted;
}

function setSanitizedProperty(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function enumerableValueEntries(value: object): Array<[string, unknown]> {
  const entries: Array<[string, unknown]> = [];
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor !== undefined && 'value' in descriptor) {
      entries.push([key, descriptor.value]);
    }
  }
  return entries;
}

function sanitizeErrorCause(cause: Error, seen: WeakSet<object>, depth: number): Error {
  const sanitized = new Error(redactSensitiveText(cause.message));
  sanitized.name = redactSensitiveText(cause.name);
  if (typeof cause.stack === 'string') {
    sanitized.stack = redactSensitiveText(cause.stack);
  }
  if ('cause' in cause) {
    sanitized.cause = sanitizeCause(cause.cause, seen, depth + 1);
  }

  for (const [key, propertyValue] of enumerableValueEntries(cause)) {
    if (key === 'name' || key === 'message' || key === 'stack' || key === 'cause') {
      continue;
    }
    setSanitizedProperty(
      sanitized,
      redactSensitiveText(key),
      SENSITIVE_KEY_PATTERN.test(key) ? REDACTED_VALUE : sanitizeCause(propertyValue, seen, depth + 1),
    );
  }
  return sanitized;
}

function sanitizeObjectCause(value: object, seen: WeakSet<object>, depth: number): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeCause(entry, seen, depth + 1));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, propertyValue] of enumerableValueEntries(value)) {
    setSanitizedProperty(
      sanitized,
      redactSensitiveText(key),
      SENSITIVE_KEY_PATTERN.test(key) ? REDACTED_VALUE : sanitizeCause(propertyValue, seen, depth + 1),
    );
  }
  return sanitized;
}

function sanitizeCause(value: unknown, seen: WeakSet<object> = new WeakSet(), depth = 0): unknown {
  if (typeof value === 'string') {
    return redactSensitiveText(value);
  }
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
    return value;
  }
  if (depth >= MAX_CAUSE_DEPTH) {
    return REDACTED_VALUE;
  }
  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);
  try {
    if (value instanceof Error) {
      return sanitizeErrorCause(value, seen, depth);
    }
    return sanitizeObjectCause(value, seen, depth);
  } finally {
    seen.delete(value);
  }
}

export class DiscordCrawlerError<Code extends string = string> extends Error {
  readonly code: Code;
  override readonly cause?: unknown;

  constructor(code: Code, message: string, options: ErrorOptions = {}) {
    super(redactSensitiveText(message));
    this.name = new.target.name;
    this.code = code;
    this.cause = sanitizeCause(options.cause);
    if (typeof this.stack === 'string') {
      this.stack = redactSensitiveText(this.stack);
    }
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
