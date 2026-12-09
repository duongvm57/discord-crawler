import assert from 'node:assert/strict';
import test from 'node:test';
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

test('error hierarchy preserves type, code, cause, and serialization shape', () => {
  const cause = new Error('root cause');
  const cdpError = new CdpConnectionError('CDP_UNREACHABLE', 'cdp failed', { cause });

  assert.ok(cdpError instanceof Error);
  assert.ok(cdpError instanceof DiscordCrawlerError);
  assert.ok(cdpError instanceof CdpConnectionError);
  assert.equal(cdpError.name, 'CdpConnectionError');
  assert.equal(cdpError.code, 'CDP_UNREACHABLE');
  assert.equal(cdpError.cause, cause);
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
  assert.equal(error.cause, cause);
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
    `authorization=${REDACTED_VALUE}&foo=1`,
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
    `x-discord-locale=${REDACTED_VALUE}&z=1`,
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
    `cookie=${REDACTED_VALUE}&foo=1`,
  );
  assert.equal(
    redactSensitiveText('Set-Cookie: a=b; Expires=Wed, 21 Oct 2015 07:28:00 GMT\nnext'),
    `Set-Cookie: ${REDACTED_VALUE}\nnext`,
  );
});

test('redacts exact extra secrets and ignores empty secrets', () => {
  assert.equal(
    redactSensitiveText('alpha beta gamma beta', ['beta', '']),
    `alpha ${REDACTED_VALUE} gamma ${REDACTED_VALUE}`,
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

test('constructed errors never retain sensitive values in message or JSON output', () => {
  const sensitiveInputs = [
    `Authorization: Bearer ${discordToken}`,
    `{"x-super-properties": "x-secret"}`,
    `Cookie: session=cookie-secret; other=value`,
  ];

  for (const input of sensitiveInputs) {
    const error = new DiscordCrawlerError('TEST_ERROR', input);
    const serialized = JSON.stringify(error);
    assert.equal(error.message.includes(discordToken), false);
    assert.equal(error.message.includes('x-secret'), false);
    assert.equal(error.message.includes('cookie-secret'), false);
    assert.equal(serialized.includes(discordToken), false);
    assert.equal(serialized.includes('x-secret'), false);
    assert.equal(serialized.includes('cookie-secret'), false);
  }

  const cause = new Error(`Authorization: ${discordToken}`);
  const error = new DiscordApiError('API_HTTP_ERROR', `authorization=${discordToken}`, { cause, status: 500 });
  assert.equal(error.cause, cause);
  assert.equal(error.message, `authorization=${REDACTED_VALUE}`);
  assert.equal(JSON.stringify(error).includes(discordToken), false);
});
