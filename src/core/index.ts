import type {
  CreateClientOptions,
  DiscordApiClient,
  DoctorOptions,
  DoctorReport,
  RestartDiscordOptions,
  RestartDiscordResult,
} from '../shared/types.ts';
import { connectDiscordCdp, type ConnectDependencies } from './cdp-client.ts';
import { CdpDiscordApiClient } from './discord-api.ts';
import {
  restartDiscordWithDebugPortWithDependencies,
  runDoctorWithDependencies,
  type LauncherDependencies,
} from './discord-launcher.ts';

export {
  ChromeRemoteInterfaceTransport,
  DiscordCdpConnection,
  connectDiscordCdp,
  detectWindowsHostCandidates,
  isWslEnvironment,
  parseDefaultRouteGateways,
  parseProcNetRouteGateways,
  parseResolvConfNameservers,
  probeTcpEndpoint,
  redactErrorText,
  resolveCdpHost,
  sanitizedErrorCause,
  selectDiscordTarget,
} from './cdp-client.ts';

export { CdpDiscordApiClient } from './discord-api.ts';
export type { ApiRequestExecutor, DiscordApiClientDependencies, SleepFunction } from './discord-api.ts';

export {
  compareDiscordVersions,
  findLatestDiscordExecutable,
  latestDiscordAppFolder,
  restartDiscordWithDebugPortWithDependencies,
  runDoctorWithDependencies,
} from './discord-launcher.ts';
export type {
  DoctorDependencies,
  LauncherCommandRunner,
  LauncherDependencies,
  SpawnDetachedRunner,
} from './discord-launcher.ts';

export type {
  CdpSession,
  CdpTargetDescriptor,
  CdpTransport,
  ConnectDependencies,
  HostResolution,
  HostResolutionDependencies,
} from './cdp-client.ts';

export type CreateClientDependencies = ConnectDependencies & LauncherDependencies;

export async function createDiscordApiClientWithDependencies(
  options: CreateClientOptions = {},
  deps: CreateClientDependencies = {},
): Promise<DiscordApiClient> {
  let host = options.host;
  if (options.restartDiscord === true) {
    const restartResult = await restartDiscordWithDebugPortWithDependencies({ port: options.port }, deps);
    host = host ?? restartResult.host;
  }

  const connection = await connectDiscordCdp({
    host,
    port: options.port,
    authTimeoutMs: options.authTimeoutMs,
    requestTimeoutMs: options.requestTimeoutMs,
  }, deps);
  return new CdpDiscordApiClient(connection);
}

export async function createDiscordApiClient(options: CreateClientOptions = {}): Promise<DiscordApiClient> {
  return createDiscordApiClientWithDependencies(options);
}

export async function runDoctor(options: DoctorOptions = {}): Promise<DoctorReport> {
  return runDoctorWithDependencies(options);
}

export async function restartDiscordWithDebugPort(options: RestartDiscordOptions = {}): Promise<RestartDiscordResult> {
  return restartDiscordWithDebugPortWithDependencies(options);
}
