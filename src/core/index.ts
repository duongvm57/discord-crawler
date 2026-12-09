import { DiscordCrawlerError } from '../shared/errors.ts';
import type {
  CreateClientOptions,
  DiscordApiClient,
  DoctorOptions,
  DoctorReport,
  RestartDiscordOptions,
  RestartDiscordResult,
} from '../shared/types.ts';

export async function createDiscordApiClient(_options?: CreateClientOptions): Promise<DiscordApiClient> {
  throw new DiscordCrawlerError('NOT_IMPLEMENTED', 'Core module is implemented in Slice 1 (feat/core).');
}

export async function runDoctor(_options?: DoctorOptions): Promise<DoctorReport> {
  throw new DiscordCrawlerError('NOT_IMPLEMENTED', 'Core module is implemented in Slice 1 (feat/core).');
}

export async function restartDiscordWithDebugPort(_options?: RestartDiscordOptions): Promise<RestartDiscordResult> {
  throw new DiscordCrawlerError('NOT_IMPLEMENTED', 'Core module is implemented in Slice 1 (feat/core).');
}
