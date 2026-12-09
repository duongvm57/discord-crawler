import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import type {
  CdpEvaluateResult,
  CdpSession,
  CdpTargetDescriptor,
  CdpTransport,
} from '../../src/core/cdp-client.ts';
import {
  compareDiscordVersions,
  findLatestDiscordExecutable,
  latestDiscordAppFolder,
  restartDiscordWithDebugPortWithDependencies,
  runDoctorWithDependencies,
  type LauncherCommandRunner,
} from '../../src/core/discord-launcher.ts';

interface CommandCall {
  command: string;
  args: string[];
}

function windowsDiscordPath(): string {
  return 'C:\\Users\\tester\\AppData\\Local\\Discord\\app-1.0.9271\\Discord.exe';
}

function powershellRunner(calls: CommandCall[], discordPath = windowsDiscordPath()): LauncherCommandRunner {
  return async (command, args) => {
    calls.push({ command, args: [...args] });
    const script = args[2] ?? '';
    if (command === 'powershell.exe' && script.includes('Get-ChildItem')) {
      return { stdout: `${discordPath}\n`, stderr: '' };
    }
    return { stdout: '', stderr: '' };
  };
}

function discordTarget(): CdpTargetDescriptor {
  return {
    id: 'target-1',
    type: 'page',
    title: 'Discord',
    url: 'https://discord.com/channels/@me',
    webSocketDebuggerUrl: 'ws://127.0.0.1:41829/devtools/page/target-1',
  };
}

type EvaluateParams = Parameters<CdpSession['Runtime']['evaluate']>[0];

class FakeDoctorSession implements CdpSession {
  listeners: Array<(params: unknown) => void> = [];
  closed = false;

  Network = {
    enable: async (): Promise<void> => {},
  };

  Runtime = {
    evaluate: async (params: EvaluateParams): Promise<CdpEvaluateResult> => {
      if (params.expression.includes('dispatchEvent')) {
        this.emitAuth();
      }
      return { result: { type: 'boolean', value: true } };
    },
  };

  onNetworkRequestWillBeSent(listener: (params: unknown) => void): unknown {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((entry) => entry !== listener);
    };
  }

  emitAuth(): void {
    for (const listener of [...this.listeners]) {
      listener({
        request: {
          url: 'https://discord.com/api/v9/users/@me',
          headers: {
            Authorization: 'doctor-secret-token',
            'X-Super-Properties': 'doctor-x-secret',
          },
        },
      });
    }
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeDoctorTransport implements CdpTransport {
  listError: unknown;
  readonly targets: CdpTargetDescriptor[];
  readonly sessions: FakeDoctorSession[];

  constructor(targets: CdpTargetDescriptor[], sessions: FakeDoctorSession[]) {
    this.targets = targets;
    this.sessions = sessions;
  }

  async listTargets(): Promise<CdpTargetDescriptor[]> {
    if (this.listError !== undefined) {
      throw this.listError;
    }
    return this.targets;
  }

  async connect(): Promise<CdpSession> {
    const session = this.sessions.shift();
    if (session === undefined) {
      throw new Error('No fake doctor session available');
    }
    return session;
  }
}

function offlineHostDeps() {
  return {
    env: {},
    isWsl: () => false,
    execFile: async () => {
      throw new Error('offline');
    },
    readFile: async () => {
      throw new Error('offline');
    },
  };
}

test('compareDiscordVersions và latestDiscordAppFolder sort semantic version', () => {
  assert.equal(compareDiscordVersions('app-1.0.9271', 'app-1.0.9269') > 0, true);
  assert.equal(compareDiscordVersions('app-1.0.10', 'app-1.0.9') > 0, true);
  assert.equal(latestDiscordAppFolder(['app-1.0.9269', 'app-1.0.9271', 'other', 'app-1.0.10']), 'app-1.0.9271');
});

test('findLatestDiscordExecutable trên WSL gọi powershell với version sort đúng', async () => {
  const calls: CommandCall[] = [];
  const path = await findLatestDiscordExecutable({
    platform: 'linux',
    isWsl: () => true,
    runCommand: powershellRunner(calls),
  });

  assert.equal(path, windowsDiscordPath());
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.command, 'powershell.exe');
  assert.deepEqual(calls[0]?.args.slice(0, 2), ['-NoProfile', '-Command']);
  assert.equal(calls[0]?.args[2]?.includes('[version]($_.Name -replace \'^app-\', \'\')'), true);
});

test('findLatestDiscordExecutable trên Windows đọc trực tiếp và chọn version mới nhất', async () => {
  const path = await findLatestDiscordExecutable({
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' },
    readDir: async () => ['app-1.0.9269', 'app-1.0.9271', 'app-1.0.10'],
    fileExists: async () => true,
  });

  assert.equal(path.includes('app-1.0.9271\\Discord.exe'), true);
  assert.equal(path.startsWith('C:\\Users\\tester\\AppData\\Local\\Discord'), true);
});

test('restartDiscordWithDebugPort trên WSL chỉ khi được gọi sẽ stop, start detached và poll CDP', async () => {
  const calls: CommandCall[] = [];
  const probed: string[] = [];
  const result = await restartDiscordWithDebugPortWithDependencies({ port: 41829, timeoutMs: 100 }, {
    platform: 'linux',
    isWsl: () => true,
    runCommand: powershellRunner(calls),
    probeCdp: async (host) => {
      probed.push(host);
      return true;
    },
    sleep: async () => {},
    execFile: async () => {
      throw new Error('offline');
    },
    readFile: async () => {
      throw new Error('offline');
    },
  });

  assert.equal(result.restarted, true);
  assert.equal(result.host, '127.0.0.1');
  assert.equal(result.discordPath, windowsDiscordPath());
  assert.equal(calls.length, 3);
  assert.equal(calls[1]?.args[2]?.includes('Stop-Process'), true);
  assert.equal(calls[2]?.args[2]?.includes('Start-Process'), true);
  assert.equal(calls[2]?.args[2]?.includes('--remote-debugging-port=41829'), true);
  assert.deepEqual(probed, ['127.0.0.1']);
});

test('restartDiscordWithDebugPort trên Windows kill bằng taskkill và spawn Discord.exe trực tiếp', async () => {
  const calls: CommandCall[] = [];
  const spawned: Array<{ executable: string; args: string[] }> = [];
  const result = await restartDiscordWithDebugPortWithDependencies({ port: 41829, timeoutMs: 100 }, {
    platform: 'win32',
    env: { LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local' },
    readDir: async () => ['app-1.0.9271'],
    fileExists: async () => true,
    runCommand: async (command, args) => {
      calls.push({ command, args: [...args] });
      return { stdout: '', stderr: '' };
    },
    spawnDetached: async (executable, args) => {
      spawned.push({ executable, args: [...args] });
    },
    probeCdp: async () => true,
    sleep: async () => {},
  });

  assert.equal(result.restarted, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.command, 'taskkill.exe');
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0]?.executable.endsWith('app-1.0.9271\\Discord.exe'), true);
  assert.deepEqual(spawned[0]?.args, ['--remote-debugging-port=41829']);
});

test('restartDiscordWithDebugPort timeout CDP ném DISCORD_RESTART_FAILED', async () => {
  const calls: CommandCall[] = [];
  const error = await restartDiscordWithDebugPortWithDependencies({ port: 41829, timeoutMs: 1 }, {
    platform: 'linux',
    isWsl: () => true,
    runCommand: powershellRunner(calls),
    probeCdp: async () => false,
    sleep: async () => {},
    execFile: async () => {
      throw new Error('offline');
    },
    readFile: async () => {
      throw new Error('offline');
    },
  }).catch((caught: unknown) => caught);

  assert.equal(error instanceof Error, true);
  assert.equal((error as { code?: string }).code, 'DISCORD_RESTART_FAILED');
});

test('runDoctor không restart khi options.restart không được bật', async () => {
  const calls: CommandCall[] = [];
  const session = new FakeDoctorSession();
  const transport = new FakeDoctorTransport([discordTarget()], [session]);
  const report = await runDoctorWithDependencies({ host: '127.0.0.1', port: 41829, authTimeoutMs: 50 }, {
    ...offlineHostDeps(),
    transport,
    runCommand: powershellRunner(calls),
  });

  assert.equal(report.ok, true);
  assert.equal(report.cdpReachable, true);
  assert.equal(report.targetFound, true);
  assert.equal(report.authCaptured, true);
  assert.equal(report.restarted, false);
  assert.equal(calls.length, 0);
  const serialized = inspect(report, { depth: 10 });
  assert.equal(serialized.includes('doctor-secret-token'), false);
  assert.equal(serialized.includes('doctor-x-secret'), false);
});

test('runDoctor với restart=true gọi restart opt-in và báo discordPath', async () => {
  const calls: CommandCall[] = [];
  const session = new FakeDoctorSession();
  const transport = new FakeDoctorTransport([discordTarget()], [session]);
  const report = await runDoctorWithDependencies({ restart: true, port: 41829, authTimeoutMs: 50 }, {
    platform: 'linux',
    isWsl: () => true,
    runCommand: powershellRunner(calls),
    probeCdp: async () => true,
    sleep: async () => {},
    execFile: async () => {
      throw new Error('offline');
    },
    readFile: async () => {
      throw new Error('offline');
    },
    env: {},
    transport,
  });

  assert.equal(report.ok, true);
  assert.equal(report.restarted, true);
  assert.equal(report.discordPath, windowsDiscordPath());
  assert.equal(calls.some((call) => call.args[2]?.includes('Start-Process')), true);
});

test('runDoctor báo target missing mà không ném lỗi', async () => {
  const transport = new FakeDoctorTransport([], []);
  const report = await runDoctorWithDependencies({ host: '127.0.0.1', port: 41829 }, {
    ...offlineHostDeps(),
    transport,
  });

  assert.equal(report.ok, false);
  assert.equal(report.cdpReachable, true);
  assert.equal(report.targetFound, false);
  assert.equal(report.authCaptured, false);
  assert.equal(report.message.includes('không tìm thấy Discord page target'), true);
});

test('runDoctor khi restart failure trả report lỗi thay vì crash', async () => {
  const calls: CommandCall[] = [];
  const report = await runDoctorWithDependencies({ restart: true, port: 41829 }, {
    platform: 'linux',
    isWsl: () => true,
    runCommand: async (command, args) => {
      calls.push({ command, args: [...args] });
      return { stdout: '', stderr: '' };
    },
    env: {},
  });

  assert.equal(report.ok, false);
  assert.equal(report.restarted, false);
  assert.equal(report.message.length > 0, true);
  assert.equal(calls.length, 1);
});

test('security gate: DoctorReport redact Authorization và X-Super-Properties trong lỗi CDP', async () => {
  const transport = new FakeDoctorTransport([], []);
  transport.listError = new Error('authorization=doctor-secret-token x-super-properties=doctor-x-secret');
  const report = await runDoctorWithDependencies({ host: '127.0.0.1', port: 41829 }, {
    ...offlineHostDeps(),
    transport,
  });

  const serialized = inspect(report, { depth: 10 });
  assert.equal(serialized.includes('doctor-secret-token'), false);
  assert.equal(serialized.includes('doctor-x-secret'), false);
  assert.equal(serialized.includes('[REDACTED]'), true);
});
