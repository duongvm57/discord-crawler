import { execFile, spawn } from 'node:child_process';
import { access, readdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { CdpConnectionError, redactSensitiveText } from '../shared/errors.ts';
import {
  DEFAULT_CDP_PORT,
  type DoctorOptions,
  type DoctorReport,
  type RestartDiscordOptions,
  type RestartDiscordResult,
} from '../shared/types.ts';
import {
  ChromeRemoteInterfaceTransport,
  connectDiscordCdp,
  detectWindowsHostCandidates,
  isWslEnvironment,
  probeTcpEndpoint,
  resolveCdpHost,
  sanitizedErrorCause,
  selectDiscordTarget,
  type CdpProbe,
  type ConnectDependencies,
  type HostResolution,
} from './cdp-client.ts';

const DEFAULT_RESTART_TIMEOUT_MS = 30_000;
const RESTART_POLL_INTERVAL_MS = 250;

export type LauncherCommandRunner = (command: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;
export type SpawnDetachedRunner = (executable: string, args: string[]) => Promise<void>;
export type LauncherSleep = (ms: number) => Promise<void>;

export interface LauncherDependencies {
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  isWsl?: () => boolean | Promise<boolean>;
  runCommand?: LauncherCommandRunner;
  spawnDetached?: SpawnDetachedRunner;
  probeCdp?: CdpProbe;
  sleep?: LauncherSleep;
  readDir?: (path: string) => Promise<string[]>;
  fileExists?: (path: string) => Promise<boolean>;
  readFile?: (path: string) => Promise<string>;
  execFile?: (command: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;
}

export interface DoctorDependencies extends ConnectDependencies, LauncherDependencies {
}

const execFileAsync = promisify(execFile);

const defaultCommandRunner: LauncherCommandRunner = async (command, args) => {
  const result = await execFileAsync(command, args);
  return {
    stdout: String(result.stdout),
    stderr: String(result.stderr),
  };
};

const defaultSpawnDetached: SpawnDetachedRunner = async (executable, args) => {
  const child = spawn(executable, args, {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
};

const defaultSleep: LauncherSleep = async (ms) => {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
};

const defaultReadDir = async (path: string): Promise<string[]> => readdir(path);

const defaultFileExists = async (path: string): Promise<boolean> => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

function joinWindowsPath(...parts: string[]): string {
  return parts.filter((part) => part.length > 0).join('\\').replace(/\\{2,}/g, '\\');
}

function compareVersionParts(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number.parseInt(part, 10));
  const rightParts = right.split('.').map((part) => Number.parseInt(part, 10));
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = Number.isFinite(leftParts[index]) ? leftParts[index] ?? 0 : 0;
    const rightPart = Number.isFinite(rightParts[index]) ? rightParts[index] ?? 0 : 0;
    if (leftPart !== rightPart) {
      return leftPart - rightPart;
    }
  }
  return 0;
}

export function compareDiscordVersions(left: string, right: string): number {
  return compareVersionParts(left.replace(/^app-/, ''), right.replace(/^app-/, ''));
}

export function latestDiscordAppFolder(folderNames: string[]): string | undefined {
  return folderNames
    .filter((name) => /^app-\d+(?:\.\d+)*$/.test(name))
    .sort((left, right) => compareDiscordVersions(right, left))[0];
}

function powershellQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function findDiscordPowerShellScript(): string {
  return "$base = Join-Path $env:LOCALAPPDATA 'Discord'; "
    + "Get-ChildItem -LiteralPath $base -Directory -Filter 'app-*' -ErrorAction SilentlyContinue "
    + "| Where-Object { Test-Path (Join-Path $_.FullName 'Discord.exe') } "
    + "| Sort-Object { [version]($_.Name -replace '^app-', '') } -Descending "
    + '| Select-Object -First 1 '
    + '| ForEach-Object { Join-Path $_.FullName \'Discord.exe\' }';
}

async function resolveIsWsl(deps: LauncherDependencies): Promise<boolean> {
  if (deps.isWsl !== undefined) {
    return deps.isWsl();
  }
  return isWslEnvironment(deps.readFile);
}

export async function findLatestDiscordExecutable(deps: LauncherDependencies = {}): Promise<string> {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;

  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA;
    if (localAppData === undefined || localAppData.trim() === '') {
      throw new Error('LOCALAPPDATA chưa được cấu hình trên Windows.');
    }
    const readDirectory = deps.readDir ?? defaultReadDir;
    const fileExists = deps.fileExists ?? defaultFileExists;
    const discordRoot = joinWindowsPath(localAppData, 'Discord');
    const entries = await readDirectory(discordRoot);
    const candidates = entries
      .filter((name) => /^app-\d+(?:\.\d+)*$/.test(name))
      .sort((left, right) => compareDiscordVersions(right, left));

    for (const folder of candidates) {
      const executable = joinWindowsPath(discordRoot, folder, 'Discord.exe');
      if (await fileExists(executable)) {
        return executable;
      }
    }
    throw new Error(`Không tìm thấy Discord.exe trong ${discordRoot}.`);
  }

  if (!await resolveIsWsl(deps)) {
    throw new Error('Restart Discord Desktop chỉ được hỗ trợ trên Windows hoặc từ WSL2 tới Windows host.');
  }

  const runCommand = deps.runCommand ?? defaultCommandRunner;
  const result = await runCommand('powershell.exe', ['-NoProfile', '-Command', findDiscordPowerShellScript()]);
  const discordPath = result.stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0);
  if (discordPath === undefined) {
    throw new Error('Không tìm thấy Discord.exe mới nhất trong %LOCALAPPDATA%\\Discord trên Windows host.');
  }
  return discordPath;
}

async function stopDiscordProcesses(isWindowsNative: boolean, deps: LauncherDependencies): Promise<void> {
  const runCommand = deps.runCommand ?? defaultCommandRunner;
  try {
    if (isWindowsNative) {
      await runCommand('taskkill.exe', ['/IM', 'Discord.exe', '/F', '/T']);
    } else {
      await runCommand('powershell.exe', [
        '-NoProfile',
        '-Command',
        'Get-Process Discord -ErrorAction SilentlyContinue | Stop-Process -Force',
      ]);
    }
  } catch {
  }
}

async function launchDiscordWithDebugPort(discordPath: string, port: number, isWindowsNative: boolean, deps: LauncherDependencies): Promise<void> {
  const debugFlag = `--remote-debugging-port=${port}`;
  if (isWindowsNative) {
    const spawnDetached = deps.spawnDetached ?? defaultSpawnDetached;
    await spawnDetached(discordPath, [debugFlag]);
    return;
  }

  const runCommand = deps.runCommand ?? defaultCommandRunner;
  await runCommand('powershell.exe', [
    '-NoProfile',
    '-Command',
    `Start-Process -FilePath ${powershellQuote(discordPath)} -ArgumentList ${powershellQuote(debugFlag)}`,
  ]);
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  const result: string[] = [];
  for (const value of values) {
    if (value !== undefined && value.trim() !== '' && !result.includes(value)) {
      result.push(value.trim());
    }
  }
  return result;
}

async function waitForCdpPort(input: {
  port: number;
  timeoutMs: number;
  hosts: string[];
  probeCdp: CdpProbe;
  sleep: LauncherSleep;
}): Promise<string | undefined> {
  const deadline = Date.now() + input.timeoutMs;
  for (;;) {
    for (const host of input.hosts) {
      if (await input.probeCdp(host, input.port)) {
        return host;
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return undefined;
    }
    await input.sleep(Math.min(RESTART_POLL_INTERVAL_MS, remaining));
  }
}

async function restartHostCandidates(isWindowsNative: boolean, deps: LauncherDependencies): Promise<string[]> {
  const env = deps.env ?? process.env;
  const wslWindowsHosts = isWindowsNative ? [] : await detectWindowsHostCandidates(deps);
  return uniqueStrings(['127.0.0.1', env.DISCORD_CDP_HOST, ...wslWindowsHosts]);
}

export async function restartDiscordWithDebugPortWithDependencies(
  options: RestartDiscordOptions = {},
  deps: LauncherDependencies = {},
): Promise<RestartDiscordResult> {
  const port = options.port ?? DEFAULT_CDP_PORT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_RESTART_TIMEOUT_MS;
  const platform = deps.platform ?? process.platform;
  const isWindowsNative = platform === 'win32';

  if (!isWindowsNative && !await resolveIsWsl(deps)) {
    throw new CdpConnectionError(
      'DISCORD_RESTART_FAILED',
      'Không thể restart Discord Desktop vì máy không phải Windows và không phát hiện môi trường WSL2.',
    );
  }

  let discordPath: string;
  try {
    discordPath = await findLatestDiscordExecutable(deps);
  } catch (error) {
    throw new CdpConnectionError('DISCORD_RESTART_FAILED', `Không tìm được Discord Desktop mới nhất: ${redactSensitiveText(error instanceof Error ? error.message : String(error))}`, {
      cause: sanitizedErrorCause(error),
    });
  }

  await stopDiscordProcesses(isWindowsNative, deps);
  try {
    await launchDiscordWithDebugPort(discordPath, port, isWindowsNative, deps);
  } catch (error) {
    throw new CdpConnectionError('DISCORD_RESTART_FAILED', `Không khởi động được Discord với debug port ${port}.`, {
      cause: sanitizedErrorCause(error),
    });
  }

  const hosts = await restartHostCandidates(isWindowsNative, deps);
  const host = await waitForCdpPort({
    port,
    timeoutMs,
    hosts,
    probeCdp: deps.probeCdp ?? probeTcpEndpoint,
    sleep: deps.sleep ?? defaultSleep,
  });

  if (host === undefined) {
    throw new CdpConnectionError(
      'DISCORD_RESTART_FAILED',
      `Discord đã được khởi động lại nhưng CDP port ${port} không reachable sau ${timeoutMs}ms.`,
    );
  }

  return {
    restarted: true,
    host,
    port,
    discordPath,
  };
}

function doctorMessage(error: unknown): string {
  if (error instanceof Error) {
    return redactSensitiveText(error.message);
  }
  return redactSensitiveText(String(error));
}

function baseDoctorReport(host: string, port: number, message: string): DoctorReport {
  return {
    ok: false,
    host,
    port,
    cdpReachable: false,
    targetFound: false,
    authCaptured: false,
    message,
  };
}

export async function runDoctorWithDependencies(options: DoctorOptions = {}, deps: DoctorDependencies = {}): Promise<DoctorReport> {
  const port = options.port ?? DEFAULT_CDP_PORT;
  let restarted = false;
  let discordPath: string | undefined;
  let restartedHost: string | undefined;

  if (options.restart === true) {
    try {
      const restartResult = await restartDiscordWithDebugPortWithDependencies({ port }, deps);
      restarted = restartResult.restarted;
      discordPath = restartResult.discordPath;
      restartedHost = restartResult.host;
    } catch (error) {
      return {
        ...baseDoctorReport(options.host ?? '127.0.0.1', port, doctorMessage(error)),
        restarted: false,
      };
    }
  }

  const resolution: HostResolution = restartedHost !== undefined
    ? { host: restartedHost, source: 'explicit', attemptedHosts: [restartedHost] }
    : await resolveCdpHost({ host: options.host, port }, deps);
  const host = resolution.host;
  const transport = deps.transport ?? new ChromeRemoteInterfaceTransport();

  let report = baseDoctorReport(host, port, 'Không kết nối được CDP.');
  report.restarted = restarted;
  report.discordPath = discordPath;

  try {
    const targets = await transport.listTargets({ host, port });
    report.cdpReachable = true;
    const target = selectDiscordTarget(targets);
    report.targetFound = target !== undefined;
    report.targetTitle = target?.title;

    if (target === undefined) {
      report.message = 'CDP reachable nhưng không tìm thấy Discord page target. Hãy mở Discord Desktop và đăng nhập.';
      return report;
    }

    try {
      const connection = await connectDiscordCdp({
        host,
        port,
        authTimeoutMs: options.authTimeoutMs,
      }, { ...deps, transport });
      report.authCaptured = connection.authCaptured;
      report.targetTitle = connection.target.title;
      await connection.close();
      report.ok = report.cdpReachable && report.targetFound && report.authCaptured;
      report.message = report.ok
        ? 'CDP reachable, Discord target đã sẵn sàng và Authorization đã capture được trong RAM.'
        : 'Không capture được Authorization trong session CDP.';
    } catch (error) {
      report.message = doctorMessage(error);
    }
  } catch (error) {
    report.message = doctorMessage(error);
  }

  return report;
}
