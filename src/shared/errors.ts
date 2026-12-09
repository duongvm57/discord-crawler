export const REDACTED_VALUE = '[REDACTED]';

const DISCORD_TOKEN_PATTERN = /(?<![A-Za-z0-9_-])(?:mfa\.[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,})(?![A-Za-z0-9_-])/g;
const SENSITIVE_KEY_PATTERN = /^(?:authorization|cookie|set-cookie|x-[a-z0-9_-]+)$/i;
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

function skipWhitespace(input: string, index: number, level = 0): number {
  let cursor = index;
  const maxEscapedSlashes = level > 0 ? (level + 1) / 2 : 0;

  while (cursor < input.length) {
    if (/\s/.test(input[cursor] as string)) {
      cursor += 1;
      continue;
    }

    if (maxEscapedSlashes > 0 && input[cursor] === '\\') {
      let slashEnd = cursor;
      while (input[slashEnd] === '\\') {
        slashEnd += 1;
      }
      const slashCount = slashEnd - cursor;
      const escapedChar = input[slashEnd];
      if (
        slashCount <= maxEscapedSlashes
        && (slashCount & (slashCount - 1)) === 0
        && (escapedChar === 'n' || escapedChar === 'r' || escapedChar === 't')
      ) {
        cursor = slashEnd + 1;
        continue;
      }
    }

    break;
  }
  return cursor;
}

interface ValueClose {
  delimiterStart: number;
  quoteEnd: number;
}

interface ValueCloseCache {
  byQuoteIndex: Map<number, ValueClose | undefined>;
}

interface QuoteIndexes {
  double: Int32Array;
  single: Int32Array;
}

interface QuotedValueMatch {
  valueStart: number;
  close: ValueClose;
}

interface UnquotedValueMatch {
  valueStart: number;
  valueEnd: number;
}

function isSupportedEscapeLevel(level: number): boolean {
  const units = level + 1;
  return (units & (units - 1)) === 0;
}

function countSlashesBefore(input: string, index: number): number {
  let count = 0;
  let cursor = index - 1;
  while (cursor >= 0 && input[cursor] === '\\') {
    count += 1;
    cursor -= 1;
  }
  return count;
}

function readExactQuoteDelimiter(input: string, index: number, level: number, quote: string): number | undefined {
  for (let offset = 0; offset < level; offset += 1) {
    if (input[index + offset] !== '\\') {
      return undefined;
    }
  }
  return input[index + level] === quote ? index + level + 1 : undefined;
}

function readOpeningValueQuote(input: string, index: number, level: number): { quote: string; valueStart: number } | undefined {
  let slashCount = 0;
  while (input[index + slashCount] === '\\') {
    slashCount += 1;
  }
  if (slashCount !== level) {
    return undefined;
  }

  const quote = input[index + slashCount];
  if (quote !== '"' && (level !== 0 || quote !== "'")) {
    return undefined;
  }
  return { quote, valueStart: index + slashCount + 1 };
}

function buildQuoteIndexes(input: string): QuoteIndexes {
  const double = new Int32Array(input.length + 1);
  const single = new Int32Array(input.length + 1);
  double[input.length] = -1;
  single[input.length] = -1;

  for (let index = input.length - 1; index >= 0; index -= 1) {
    double[index] = input[index] === '"' ? index : double[index + 1] ?? -1;
    single[index] = input[index] === "'" ? index : single[index + 1] ?? -1;
  }
  return { double, single };
}

function scanValueClose(
  input: string,
  start: number,
  quote: string,
  level: number,
  caches: Map<string, ValueCloseCache>,
  quoteIndexes: QuoteIndexes,
): ValueClose | undefined {
  const cacheKey = `${level}:${quote}`;
  let cache = caches.get(cacheKey);
  if (cache === undefined) {
    cache = { byQuoteIndex: new Map() };
    caches.set(cacheKey, cache);
  }

  const nextQuote = quote === '"' ? quoteIndexes.double : quoteIndexes.single;
  const step = 2 * (level + 1);
  const path: number[] = [];
  let outcome: ValueClose | undefined = undefined;
  let quoteIndex = start <= input.length ? nextQuote[start] ?? -1 : -1;

  while (quoteIndex !== -1) {
    if (cache.byQuoteIndex.has(quoteIndex)) {
      outcome = cache.byQuoteIndex.get(quoteIndex);
      break;
    }

    const slashCount = countSlashesBefore(input, quoteIndex);
    path.push(quoteIndex);
    if (slashCount < level) {
      outcome = undefined;
      break;
    }
    if (slashCount % step === level) {
      outcome = { delimiterStart: quoteIndex - level, quoteEnd: quoteIndex + 1 };
      break;
    }
    quoteIndex = nextQuote[quoteIndex + 1] ?? -1;
  }

  for (const position of path) {
    cache.byQuoteIndex.set(position, outcome);
  }
  return outcome;
}

function parseQuotedKeySensitiveValue(
  input: string,
  index: number,
  caches: Map<string, ValueCloseCache>,
  quoteIndexes: QuoteIndexes,
): QuotedValueMatch | undefined {
  const character = input[index];
  let level: number;
  let keyQuote: string;
  let keyStart: number;

  if ((character === '"' || character === "'") && input[index - 1] !== '\\') {
    level = 0;
    keyQuote = character;
    keyStart = index + 1;
  } else {
    if (character !== '\\' || input[index - 1] === '\\') {
      return undefined;
    }
    let quoteIndex = index;
    while (input[quoteIndex] === '\\') {
      quoteIndex += 1;
    }
    if (input[quoteIndex] !== '"') {
      return undefined;
    }
    level = quoteIndex - index;
    if (!isSupportedEscapeLevel(level)) {
      return undefined;
    }
    keyQuote = '"';
    keyStart = quoteIndex + 1;
  }

  const keyLength = sensitiveKeyLengthAt(input, keyStart);
  if (keyLength === undefined) {
    return undefined;
  }

  const keyEnd = keyStart + keyLength;
  const afterKeyQuote = readExactQuoteDelimiter(input, keyEnd, level, keyQuote);
  if (afterKeyQuote === undefined) {
    return undefined;
  }

  return parseQuotedValueAfterKey(input, afterKeyQuote, level, caches, quoteIndexes);
}

function parseUnquotedKeyQuotedValue(
  input: string,
  index: number,
  caches: Map<string, ValueCloseCache>,
  quoteIndexes: QuoteIndexes,
): QuotedValueMatch | undefined {
  if (!isUnquotedKeyBoundary(input, index) || input[index - 1] === '"' || input[index - 1] === "'") {
    return undefined;
  }

  const keyLength = sensitiveKeyLengthAt(input, index);
  if (keyLength === undefined) {
    return undefined;
  }
  if (input[skipWhitespace(input, index + keyLength)] !== '=') {
    return undefined;
  }
  return parseQuotedValueAfterKey(input, index + keyLength, 0, caches, quoteIndexes);
}

function parseQuotedValueAfterKey(
  input: string,
  afterKey: number,
  level: number,
  caches: Map<string, ValueCloseCache>,
  quoteIndexes: QuoteIndexes,
): QuotedValueMatch | undefined {
  let cursor = skipWhitespace(input, afterKey, level);
  const separator = input[cursor];
  if (separator !== ':' && !(level === 0 && separator === '=')) {
    return undefined;
  }
  cursor = skipWhitespace(input, cursor + 1, level);

  const opening = readOpeningValueQuote(input, cursor, level);
  if (opening === undefined) {
    return undefined;
  }

  const close = scanValueClose(input, opening.valueStart, opening.quote, level, caches, quoteIndexes);
  if (close === undefined) {
    return {
      valueStart: opening.valueStart,
      close: { delimiterStart: input.length, quoteEnd: input.length },
    };
  }
  return { valueStart: opening.valueStart, close };
}

function parseQuotedSensitiveValue(
  input: string,
  index: number,
  caches: Map<string, ValueCloseCache>,
  quoteIndexes: QuoteIndexes,
): QuotedValueMatch | undefined {
  return parseQuotedKeySensitiveValue(input, index, caches, quoteIndexes)
    ?? parseUnquotedKeyQuotedValue(input, index, caches, quoteIndexes);
}

function redactQuotedKeyValues(input: string): string {
  const caches = new Map<string, ValueCloseCache>();
  const quoteIndexes = buildQuoteIndexes(input);
  let result = '';
  let index = 0;

  while (index < input.length) {
    const parsed = parseQuotedSensitiveValue(input, index, caches, quoteIndexes);
    if (parsed !== undefined) {
      result += `${input.slice(index, parsed.valueStart)}${REDACTED_VALUE}${input.slice(parsed.close.delimiterStart, parsed.close.quoteEnd)}`;
      index = parsed.close.quoteEnd;
      continue;
    }

    result += input[index];
    index += 1;
  }

  return result;
}

function isUnquotedKeyBoundary(input: string, index: number): boolean {
  return index === 0 || !isKeyCharacter(input[index - 1]);
}

function skipHorizontalWhitespace(input: string, index: number): number {
  let cursor = index;
  while (input[cursor] === ' ' || input[cursor] === '\t') {
    cursor += 1;
  }
  return cursor;
}

function isLineBreak(character: string | undefined): boolean {
  return character === '\r' || character === '\n';
}

function findLineEnd(input: string, start: number): number {
  let cursor = start;
  while (cursor < input.length && !isLineBreak(input[cursor])) {
    cursor += 1;
  }
  return cursor;
}

function isCookieKey(key: string): boolean {
  return key === 'cookie' || key === 'set-cookie';
}

function isQueryParameterStart(input: string, keyIndex: number): boolean {
  return input[keyIndex - 1] === '?' || input[keyIndex - 1] === '&';
}

function findAssignmentValueEnd(input: string, keyIndex: number, key: string, valueStart: number, lineEnd: number): number {
  if (isCookieKey(key) || !isQueryParameterStart(input, keyIndex)) {
    return lineEnd;
  }

  let cursor = valueStart;
  while (cursor < lineEnd && input[cursor] !== '&') {
    if (/\s/.test(input[cursor] as string)) {
      return lineEnd;
    }
    cursor += 1;
  }
  return cursor;
}

function isRedactedQuotedValue(input: string, index: number): boolean {
  const quote = input[index];
  if (quote !== '"' && quote !== "'") {
    return false;
  }
  const valueEnd = index + 1 + REDACTED_VALUE.length;
  return input.slice(index + 1, valueEnd) === REDACTED_VALUE && input[valueEnd] === quote;
}

function parseUnquotedSensitiveValue(input: string, index: number): UnquotedValueMatch | undefined {
  if (!isUnquotedKeyBoundary(input, index) || input[index - 1] === '"' || input[index - 1] === "'") {
    return undefined;
  }

  const keyLength = sensitiveKeyLengthAt(input, index);
  if (keyLength === undefined) {
    return undefined;
  }

  let cursor = skipHorizontalWhitespace(input, index + keyLength);
  const separator = input[cursor];
  if (separator !== ':' && separator !== '=') {
    return undefined;
  }
  cursor = skipHorizontalWhitespace(input, cursor + 1);

  const lineEnd = findLineEnd(input, cursor);
  if (cursor === lineEnd) {
    return undefined;
  }

  if (separator === '=' && isRedactedQuotedValue(input, cursor)) {
    return undefined;
  }

  const key = input.slice(index, index + keyLength).toLowerCase();
  const valueEnd = separator === ':'
    ? lineEnd
    : findAssignmentValueEnd(input, index, key, cursor, lineEnd);
  return { valueStart: cursor, valueEnd };
}

function redactUnquotedKeyValues(input: string): string {
  let result = '';
  let index = 0;

  while (index < input.length) {
    const parsed = parseUnquotedSensitiveValue(input, index);
    if (parsed !== undefined) {
      result += `${input.slice(index, parsed.valueStart)}${REDACTED_VALUE}`;
      index = parsed.valueEnd;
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
  return redactUnquotedKeyValues(redactQuotedKeyValues(input));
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
