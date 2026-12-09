import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import {
  AuthCaptureError,
  CdpConnectionError,
  DiscordApiError,
  DiscordCrawlerError,
  REDACTED_VALUE,
  TargetResolutionError,
  redactHeaders,
  redactSensitiveText,
} from '../../src/shared/errors.ts';

const discordToken = `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(27)}`;
const mfaToken = `mfa.${'m'.repeat(24)}`;

test('error hierarchy preserves type, code, sanitized cause, and serialization shape', () => {
  const cause = new Error('root cause');
  const cdpError = new CdpConnectionError('CDP_UNREACHABLE', 'cdp failed', { cause });

  assert.ok(cdpError instanceof Error);
  assert.ok(cdpError instanceof DiscordCrawlerError);
  assert.ok(cdpError instanceof CdpConnectionError);
  assert.equal(cdpError.name, 'CdpConnectionError');
  assert.equal(cdpError.code, 'CDP_UNREACHABLE');
  assert.notEqual(cdpError.cause, cause);
  assert.ok(cdpError.cause instanceof Error);
  assert.equal((cdpError.cause as Error).message, 'root cause');
  assert.deepEqual(cdpError.toJSON(), {
    name: 'CdpConnectionError',
    code: 'CDP_UNREACHABLE',
    message: 'cdp failed',
  });

  const authError = new AuthCaptureError('AUTH_TIMEOUT', 'auth timed out');
  assert.ok(authError instanceof DiscordCrawlerError);
  assert.equal(authError.name, 'AuthCaptureError');
  assert.equal(authError.code, 'AUTH_TIMEOUT');

  const targetError = new TargetResolutionError('AMBIGUOUS_TARGET', 'multiple channels match');
  assert.ok(targetError instanceof DiscordCrawlerError);
  assert.equal(targetError.name, 'TargetResolutionError');
  assert.equal(targetError.code, 'AMBIGUOUS_TARGET');
});

test('DiscordApiError retains status and retry metadata while serialization stays minimal', () => {
  const cause = new Error('http failure');
  const error = new DiscordApiError('API_RATE_LIMITED', 'rate limited', {
    cause,
    status: 429,
    retryAfterMs: 1250,
  });

  assert.ok(error instanceof DiscordCrawlerError);
  assert.ok(error instanceof DiscordApiError);
  assert.equal(error.name, 'DiscordApiError');
  assert.equal(error.code, 'API_RATE_LIMITED');
  assert.notEqual(error.cause, cause);
  assert.equal((error.cause as Error).message, 'http failure');
  assert.equal(error.status, 429);
  assert.equal(error.retryAfterMs, 1250);
  assert.deepEqual(error.toJSON(), {
    name: 'DiscordApiError',
    code: 'API_RATE_LIMITED',
    message: 'rate limited',
  });
  assert.deepEqual(JSON.parse(JSON.stringify(error)), error.toJSON());
});

test('redacts raw Discord user tokens and mfa tokens', () => {
  assert.equal(redactSensitiveText(`token ${discordToken} end`), `token ${REDACTED_VALUE} end`);
  assert.equal(redactSensitiveText(`token ${mfaToken} end`), `token ${REDACTED_VALUE} end`);
});

test('redacts Authorization header values in plain, JSON, and query-like formats', () => {
  assert.equal(
    redactSensitiveText(`Authorization: Bearer ${discordToken}`),
    `Authorization: ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText(`{"authorization": "Bot ${discordToken}"}`),
    `{"authorization": "${REDACTED_VALUE}"}`,
  );
  assert.equal(
    redactSensitiveText(`authorization=${discordToken}&foo=1`),
    `authorization=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText(`foo=1&authorization=${discordToken}`),
    `foo=1&authorization=${REDACTED_VALUE}`,
  );
});

test('redacts X-* header values in plain, JSON, and query-like formats', () => {
  assert.equal(
    redactSensitiveText('X-Super-Properties: abcdef'),
    `X-Super-Properties: ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('{"x-super-properties": "abcdef"}'),
    `{"x-super-properties": "${REDACTED_VALUE}"}`,
  );
  assert.equal(
    redactSensitiveText('x-discord-locale=en-US&z=1'),
    `x-discord-locale=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('z=1&x-contextual-properties=abcdef'),
    `z=1&x-contextual-properties=${REDACTED_VALUE}`,
  );
});

test('redacts Cookie and Set-Cookie header values completely', () => {
  assert.equal(
    redactSensitiveText('Cookie: session=abc; other=def\nnext'),
    `Cookie: ${REDACTED_VALUE}\nnext`,
  );
  assert.equal(
    redactSensitiveText('{"cookie": "session=abc; other=def"}'),
    `{"cookie": "${REDACTED_VALUE}"}`,
  );
  assert.equal(
    redactSensitiveText('cookie=session=abc&foo=1'),
    `cookie=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('Set-Cookie: a=b; Expires=Wed, 21 Oct 2015 07:28:00 GMT\nnext'),
    `Set-Cookie: ${REDACTED_VALUE}\nnext`,
  );
});

test('redacts multi-word header values through end of line', () => {
  assert.equal(
    redactSensitiveText('X-Test-Header: alpha beta gamma'),
    `X-Test-Header: ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('Cookie: a=1&b=2; session=secret'),
    `Cookie: ${REDACTED_VALUE}`,
  );
});

test('redacts multiline sensitive headers without redacting adjacent safe lines', () => {
  assert.equal(
    redactSensitiveText('Authorization: Bearer alpha beta\nX-Test-Header: one two three\nAccept: application/json\nCookie: a=1&b=2; session=secret\nContent-Type: application/json'),
    `Authorization: ${REDACTED_VALUE}\nX-Test-Header: ${REDACTED_VALUE}\nAccept: application/json\nCookie: ${REDACTED_VALUE}\nContent-Type: application/json`,
  );
});

test('redacts complete quoted values and preserves adjacent non-sensitive JSON fields', () => {
  assert.equal(
    redactSensitiveText('{"x-test-header":"alpha beta gamma"}'),
    `{"x-test-header":"${REDACTED_VALUE}"}`,
  );
  assert.equal(
    redactSensitiveText('{"x-test-header":"alpha beta gamma","safe":"keep-me"}'),
    `{"x-test-header":"${REDACTED_VALUE}","safe":"keep-me"}`,
  );
  assert.equal(
    redactSensitiveText('{"cookie":"a=1&b=2; session=secret","safe":"keep-me"}'),
    `{"cookie":"${REDACTED_VALUE}","safe":"keep-me"}`,
  );
});

test('redacts single-quoted and equals-separated quoted key values', () => {
  assert.equal(
    redactSensitiveText(`{'x-test-header': 'alpha beta gamma'}`),
    `{'x-test-header': '${REDACTED_VALUE}'}`,
  );
  assert.equal(
    redactSensitiveText(`{authorization = 'alpha beta gamma'}`),
    `{authorization = '${REDACTED_VALUE}'}`,
  );
});

test('redacts escaped nested JSON sensitive values without corrupting valid JSON', () => {
  const secret = 'x-secret-value';
  const nested = String.raw`{"error":"{\"authorization\":\"Bearer x-secret-value\",\"x-test-header\":\"x-secret-value\"}"}`;
  assert.equal(
    redactSensitiveText(nested),
    String.raw`{"error":"{\"authorization\":\"[REDACTED]\",\"x-test-header\":\"[REDACTED]\"}"}`,
  );

  const generatedNested = JSON.stringify({
    error: JSON.stringify({
      authorization: `Bearer ${secret}`,
      'x-test-header': secret,
      safe: 'keep-me',
    }),
  });
  const redacted = redactSensitiveText(generatedNested);
  assert.equal(redacted.includes(secret), false);
  const outer = JSON.parse(redacted) as { error: string };
  assert.deepEqual(JSON.parse(outer.error), {
    authorization: REDACTED_VALUE,
    'x-test-header': REDACTED_VALUE,
    safe: 'keep-me',
  });
});

test('escaped JSON redaction handles escaped quotes and backslashes inside values', () => {
  const secret = 'x-secret-value';
  const nested = JSON.stringify({
    error: JSON.stringify({
      authorization: `quote \\" backslash \\ ${secret}`,
      safe: 'keep-me',
    }),
  });
  const redacted = redactSensitiveText(nested);
  assert.equal(redacted.includes(secret), false);
  const outer = JSON.parse(redacted) as { error: string };
  assert.deepEqual(JSON.parse(outer.error), {
    authorization: REDACTED_VALUE,
    safe: 'keep-me',
  });
});

test('redacts inline sensitive headers after prefixes through end of line', () => {
  assert.equal(
    redactSensitiveText('Error: X-Test-Header: alpha beta gamma'),
    `Error: X-Test-Header: ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('safe before\nError: X-Test-Header: alpha beta gamma\nsafe after'),
    `safe before\nError: X-Test-Header: ${REDACTED_VALUE}\nsafe after`,
  );
});

test('constructed errors redact inline authorization headers in message and inspection', () => {
  const secret = 'x-secret-value';
  const error = new DiscordCrawlerError('TEST', `prefix Authorization: Bearer ${secret} suffix`);
  const inspected = inspect(error, { depth: null });

  assert.equal(error.message, `prefix Authorization: ${REDACTED_VALUE}`);
  assert.equal(error.message.includes(secret), false);
  assert.equal(inspected.includes(secret), false);
});

test('unquoted sensitive assignments fail closed through end of line', () => {
  assert.equal(
    redactSensitiveText('authorization=Bearer x-secret-value'),
    `authorization=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('x-test-header=alpha beta gamma'),
    `x-test-header=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('cookie=a=1&b=2; session=secret'),
    `cookie=${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('set-cookie=a=1&b=2; session=secret'),
    `set-cookie=${REDACTED_VALUE}`,
  );
});

test('redacts URL query authorization without consuming following query parameters', () => {
  assert.equal(
    redactSensitiveText('https://example.com/path?authorization=secret123&limit=50'),
    `https://example.com/path?authorization=${REDACTED_VALUE}&limit=50`,
  );
  assert.equal(
    redactSensitiveText('https://example.com/path?foo=1&x-test-header=secret123&limit=50'),
    `https://example.com/path?foo=1&x-test-header=${REDACTED_VALUE}&limit=50`,
  );
});

test('redacts doubly and triply escaped nested JSON sensitive values', () => {
  const secret = 'x-secret-value';

  for (const depth of [2, 3]) {
    let serialized = JSON.stringify({
      authorization: secret,
      'x-test-header': secret,
      safe: 'keep-me',
    });
    for (let layer = 1; layer < depth; layer += 1) {
      serialized = JSON.stringify({ error: serialized });
    }

    const redacted = redactSensitiveText(serialized);
    assert.equal(redacted.includes(secret), false);
    assert.equal(redacted.includes('keep-me'), true);

    let decoded: unknown = JSON.parse(redacted);
    for (let layer = 1; layer < depth; layer += 1) {
      decoded = JSON.parse((decoded as { error: string }).error);
    }
    assert.deepEqual(decoded, {
      authorization: REDACTED_VALUE,
      'x-test-header': REDACTED_VALUE,
      safe: 'keep-me',
    });
  }
});

test('redacts escaped nested JSON containing escaped whitespace around colons', () => {
  const secret = 'x-secret-value';
  const inner = `{"authorization"\n:\t"${secret}","x-test-header"\r\n:\n"${secret}","safe":"keep-me"}`;

  for (const depth of [1, 2, 3]) {
    let serialized = inner;
    for (let layer = 0; layer < depth; layer += 1) {
      serialized = JSON.stringify({ error: serialized });
    }

    const redacted = redactSensitiveText(serialized);
    assert.equal(redacted.includes(secret), false);
    assert.equal(redacted.includes('keep-me'), true);

    let decoded: unknown = JSON.parse(redacted);
    for (let layer = 0; layer < depth; layer += 1) {
      decoded = JSON.parse((decoded as { error: string }).error);
    }
    assert.deepEqual(decoded, {
      authorization: REDACTED_VALUE,
      'x-test-header': REDACTED_VALUE,
      safe: 'keep-me',
    });
  }
});

test('fails closed when quoted sensitive JSON values are truncated without closing quotes', () => {
  const truncated = '{"authorization":"unterminated-secret';
  const redacted = redactSensitiveText(truncated);
  assert.equal(redacted.includes('unterminated-secret'), false);
  assert.equal(redacted, `{"authorization":"${REDACTED_VALUE}`);

  const truncatedNested = '{"error":"{\\"x-test-header\\":\\"unterminated-nested-secret"}';
  const redactedNested = redactSensitiveText(truncatedNested);
  assert.equal(redactedNested.includes('unterminated-nested-secret'), false);
});

test('redacts exact extra secrets first and ignores empty secrets', () => {
  assert.equal(
    redactSensitiveText('alpha beta gamma beta', ['beta', '']),
    `alpha ${REDACTED_VALUE} gamma ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('framed punctuation secret-with-punctuation,! remains secret-with-punctuation,!', ['secret-with-punctuation,!']),
    `framed punctuation ${REDACTED_VALUE} remains ${REDACTED_VALUE}`,
  );
  assert.equal(
    redactSensitiveText('overlap secret-long secret', ['secret', 'secret-long']),
    `overlap ${REDACTED_VALUE} ${REDACTED_VALUE}`,
  );
});

test('redactHeaders redacts sensitive keys case-insensitively without mutating input', () => {
  const headers = {
    authorization: 'auth-value',
    Authorization: 'auth-value-2',
    cookie: 'cookie-value',
    'Set-Cookie': 'set-cookie-value',
    'X-Super-Properties': 'x-value',
    'x-discord-locale': 'en-US',
    accept: 'application/json',
    'content-type': 'application/json',
  };

  assert.deepEqual(redactHeaders(headers), {
    authorization: REDACTED_VALUE,
    Authorization: REDACTED_VALUE,
    cookie: REDACTED_VALUE,
    'Set-Cookie': REDACTED_VALUE,
    'X-Super-Properties': REDACTED_VALUE,
    'x-discord-locale': REDACTED_VALUE,
    accept: 'application/json',
    'content-type': 'application/json',
  });
  assert.equal(headers.authorization, 'auth-value');
  assert.equal(headers['X-Super-Properties'], 'x-value');
});

test('constructed errors never retain sensitive values in message, stack, or JSON output', () => {
  const sensitiveInputs = [
    `Authorization: Bearer ${discordToken}`,
    `{"x-super-properties": "x-secret"}`,
    `Cookie: session=cookie-secret; other=value`,
  ];

  for (const input of sensitiveInputs) {
    const error = new DiscordCrawlerError('TEST_ERROR', input);
    const serialized = JSON.stringify(error);
    const inspected = inspect(error, { depth: null });
    assert.equal(error.message.includes(discordToken), false);
    assert.equal(error.message.includes('x-secret'), false);
    assert.equal(error.message.includes('cookie-secret'), false);
    assert.equal(serialized.includes(discordToken), false);
    assert.equal(serialized.includes('x-secret'), false);
    assert.equal(serialized.includes('cookie-secret'), false);
    assert.equal(inspected.includes(discordToken), false);
    assert.equal(inspected.includes('x-secret'), false);
    assert.equal(inspected.includes('cookie-secret'), false);
  }

  const error = new DiscordApiError('API_HTTP_ERROR', `authorization=${discordToken}`, { cause: 'plain cause', status: 500 });
  assert.equal(error.cause, 'plain cause');
  assert.equal(error.message, `authorization=${REDACTED_VALUE}`);
  assert.equal(JSON.stringify(error).includes(discordToken), false);
});

test('string causes are redacted and primitive causes pass through', () => {
  const stringError = new DiscordCrawlerError('TEST_ERROR', 'safe', {
    cause: `Authorization: Bearer ${discordToken}`,
  });
  assert.equal(stringError.cause, `Authorization: ${REDACTED_VALUE}`);

  for (const primitive of [42, true, null, undefined, 42n]) {
    const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause: primitive });
    assert.equal(error.cause, primitive);
  }
});

test('error causes are sanitized copies with recursive nested error redaction', () => {
  const nestedSecret = 'nested-header-secret';
  const inner = Object.assign(new Error(`{"x-test-header":"${nestedSecret}","safe":"keep-me"}`), {
    headers: {
      authorization: `Bearer ${discordToken}`,
      'x-test-header': nestedSecret,
      cookie: 'session=cookie-secret',
      accept: 'application/json',
    },
  });
  const middle = new TypeError('middle cause', { cause: inner });
  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause: middle });

  assert.notEqual(error.cause, middle);
  assert.ok(error.cause instanceof Error);
  assert.equal((error.cause as Error).name, 'TypeError');
  const sanitizedMiddle = error.cause as Error & { cause?: Error & { headers?: Record<string, string> } };
  const sanitizedInner = sanitizedMiddle.cause;
  assert.ok(sanitizedInner instanceof Error);
  assert.notEqual(sanitizedInner, inner);
  assert.equal(sanitizedInner.message.includes(nestedSecret), false);
  assert.equal(sanitizedInner.message.includes('keep-me'), true);
  assert.deepEqual(sanitizedInner.headers, {
    authorization: REDACTED_VALUE,
    'x-test-header': REDACTED_VALUE,
    cookie: REDACTED_VALUE,
    accept: 'application/json',
  });

  const inspected = inspect(error, { depth: null });
  assert.equal(inspected.includes(nestedSecret), false);
  assert.equal(inspected.includes(discordToken), false);
  assert.equal(inspected.includes('cookie-secret'), false);
  assert.equal(inspected.includes('keep-me'), true);
});

test('object and array causes recursively redact sensitive keys and text values', () => {
  const secret = 'object-secret';
  const cause = {
    safe: 'keep-me',
    headers: {
      Authorization: `Bearer ${secret}`,
      'X-Test-Header': secret,
      Cookie: `session=${secret}`,
      accept: 'application/json',
    },
    events: [
      `{"x-test-header":"${secret}","safe":"keep-me"}`,
      { nested: { 'set-cookie': secret, safe: 'keep-me-too' } },
    ],
  };
  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause });
  const inspected = inspect(error, { depth: null });

  assert.notEqual(error.cause, cause);
  assert.equal(inspected.includes(secret), false);
  assert.equal(inspected.includes('keep-me'), true);
  assert.equal(inspected.includes('keep-me-too'), true);
  assert.equal(inspected.includes('application/json'), true);
});

test('circular object causes do not overflow or leak secrets during inspection', () => {
  const secret = 'circular-secret';
  const circular: { safe: string; authorization: string; self?: unknown } = {
    safe: 'keep-me',
    authorization: secret,
  };
  circular.self = circular;

  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause: circular });
  const inspected = inspect(error, { depth: null });
  assert.equal(inspected.includes(secret), false);
  assert.equal(inspected.includes('keep-me'), true);
  assert.equal(inspected.includes('[Circular]'), true);
});

test('error cause stacks are redacted before inspection', () => {
  const cause = new Error(`Authorization: Bearer ${discordToken}`);
  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause });
  const inspected = inspect(error, { depth: null });
  assert.equal(inspected.includes(discordToken), false);
  assert.equal((error.cause as Error).stack?.includes(discordToken), false);
});

test('function causes copy enumerable properties without exposing sensitive values', () => {
  const secret = 'function-secret';
  const callable = Object.assign(() => undefined, {
    headers: { authorization: secret },
    safe: 'keep-me',
  });
  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause: callable });
  const inspected = inspect(error, { depth: null });

  assert.notEqual(error.cause, callable);
  assert.equal(inspected.includes(secret), false);
  assert.equal(inspected.includes('keep-me'), true);
});

test('object keys copied into causes cannot expose raw Discord tokens', () => {
  const cause = { [discordToken]: 'safe-value' };
  const error = new DiscordCrawlerError('TEST_ERROR', 'safe', { cause });
  const inspected = inspect(error, { depth: null });

  assert.equal(inspected.includes(discordToken), false);
  assert.equal(inspected.includes('safe-value'), true);
});
