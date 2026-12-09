import { DiscordCrawlerError } from '../shared/errors.ts';

export const DISCORD_EPOCH_MS = 1_420_070_400_000n;

const SNOWFLAKE_PATTERN = /^\d{17,22}$/;

export function isSnowflake(value: string): boolean {
  return SNOWFLAKE_PATTERN.test(value);
}

export function snowflakeFromUnixMilliseconds(timestampMs: number | bigint): string {
  const milliseconds = typeof timestampMs === 'bigint' ? timestampMs : BigInt(Math.trunc(timestampMs));
  return ((milliseconds - DISCORD_EPOCH_MS) << 22n).toString();
}

export function resolveTimeBoundary(value: string): string {
  const trimmed = value.trim();
  if (isSnowflake(trimmed)) {
    return trimmed;
  }

  const timestampMs = Date.parse(trimmed);
  if (Number.isNaN(timestampMs)) {
    throw new DiscordCrawlerError(
      'INVALID_TIME_BOUNDARY',
      `Invalid --after/--before value "${value}"; expected an ISO 8601 timestamp or Discord snowflake ID.`,
    );
  }
  return snowflakeFromUnixMilliseconds(timestampMs);
}

export function compareSnowflakes(left: string, right: string): number {
  if (isSnowflake(left) && isSnowflake(right)) {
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
