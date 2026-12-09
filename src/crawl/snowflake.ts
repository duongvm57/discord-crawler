import { DiscordCrawlerError } from '../shared/errors.ts';

export const DISCORD_EPOCH_MS = 1_420_070_400_000n;

const SNOWFLAKE_PATTERN = /^\d{17,22}$/;
const DIGITS_PATTERN = /^\d+$/;
const SNOWFLAKE_INCREMENT_MASK = (1n << 22n) - 1n;

export function isSnowflake(value: string): boolean {
  return SNOWFLAKE_PATTERN.test(value);
}

function invalidTimeBoundary(value: string, reason: string): DiscordCrawlerError {
  return new DiscordCrawlerError(
    'INVALID_TIME_BOUNDARY',
    `Invalid --after/--before value "${value}"; ${reason}.`,
  );
}

export function snowflakeFromUnixMilliseconds(timestampMs: number | bigint): string {
  const milliseconds = typeof timestampMs === 'bigint' ? timestampMs : BigInt(Math.trunc(timestampMs));
  if (milliseconds < DISCORD_EPOCH_MS) {
    throw new DiscordCrawlerError(
      'INVALID_TIME_BOUNDARY',
      'Timestamps before the Discord epoch (2015-01-01T00:00:00.000Z) cannot be converted to a snowflake.',
    );
  }
  return ((milliseconds - DISCORD_EPOCH_MS) << 22n).toString();
}

export function resolveTimeBoundary(value: string, boundary: 'after' | 'before' = 'before'): string {
  const trimmed = value.trim();
  if (isSnowflake(trimmed)) {
    return trimmed;
  }
  if (DIGITS_PATTERN.test(trimmed)) {
    throw invalidTimeBoundary(value, 'Discord snowflake IDs must contain 17 to 22 digits');
  }

  const timestampMs = Date.parse(trimmed);
  if (Number.isNaN(timestampMs)) {
    throw invalidTimeBoundary(value, 'expected an ISO 8601 timestamp or Discord snowflake ID');
  }
  const milliseconds = BigInt(Math.trunc(timestampMs));
  if (milliseconds < DISCORD_EPOCH_MS) {
    throw invalidTimeBoundary(value, 'timestamps before the Discord epoch (2015-01-01T00:00:00.000Z) are not valid');
  }

  const low = (milliseconds - DISCORD_EPOCH_MS) << 22n;
  if (boundary === 'after') {
    return (low | SNOWFLAKE_INCREMENT_MASK).toString();
  }
  return low.toString();
}

export function compareSnowflakes(left: string, right: string): number {
  if (DIGITS_PATTERN.test(left) && DIGITS_PATTERN.test(right)) {
    const leftBigInt = BigInt(left);
    const rightBigInt = BigInt(right);
    if (leftBigInt < rightBigInt) {
      return -1;
    }
    if (leftBigInt > rightBigInt) {
      return 1;
    }
    return 0;
  }
  return left.localeCompare(right);
}

export function minSnowflake(values: readonly string[]): string | undefined {
  let result: string | undefined;
  for (const value of values) {
    if (result === undefined || compareSnowflakes(value, result) < 0) {
      result = value;
    }
  }
  return result;
}

export function maxSnowflake(values: readonly string[]): string | undefined {
  let result: string | undefined;
  for (const value of values) {
    if (result === undefined || compareSnowflakes(value, result) > 0) {
      result = value;
    }
  }
  return result;
}
