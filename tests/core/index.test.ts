import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  CreateClientOptions,
  DiscordApiClient,
  DoctorOptions,
  DoctorReport,
  RestartDiscordOptions,
  RestartDiscordResult,
} from '../../src/shared/types.ts';
import type {
  CdpEvaluateResult,
  CdpSession,
  CdpTargetDescriptor,
  CdpTransport,
} from '../../src/core/cdp-client.ts';
import {
  createDiscordApiClient,
  createDiscordApiClientWithDependencies,
  restartDiscordWithDebugPort,
  runDoctor,
} from '../../src/core/index.ts';

type EvaluateParams = Parameters<CdpSession['Runtime']['evaluate']>[0];

class FakeSession implements CdpSession {
  listeners: Array<(params: unknown) => void> = [];
  closed = false;

  Network = {
    enable: async (): Promise<void> => {},
  };

  Runtime = {
    evaluate: async (params: EvaluateParams): Promise<CdpEvaluateResult> => {
      if (params.expression.includes('dispatchEvent')) {
        for (const listener of [...this.listeners]) {
          listener({
            request: {
              url: 'https://discord.com/api/v9/users/@me',
              headers: {
                Authorization: 'index-secret-token',
                'X-Super-Properties': 'index-x-secret',
              },
            },
          });
        }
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

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeTransport implements CdpTransport {
  readonly targets: CdpTargetDescriptor[];
  readonly sessions: FakeSession[];

  constructor(targets: CdpTargetDescriptor[], sessions: FakeSession[]) {
    this.targets = targets;
    this.sessions = sessions;
  }

  async listTargets(): Promise<CdpTargetDescriptor[]> {
    return this.targets;
  }

  async connect(): Promise<CdpSession> {
    const session = this.sessions.shift();
    if (session === undefined) {
      throw new Error('No fake session available');
    }
    return session;
  }
}

function target(): CdpTargetDescriptor {
  return {
    id: 'target-1',
    type: 'page',
    title: 'Discord',
    url: 'https://discord.com/channels/@me',
    webSocketDebuggerUrl: 'ws://127.0.0.1:41829/devtools/page/target-1',
  };
}

test('public core contract khớp exact signatures cho Slice 2', () => {
  const create: (options?: CreateClientOptions) => Promise<DiscordApiClient> = createDiscordApiClient;
  const doctor: (options?: DoctorOptions) => Promise<DoctorReport> = runDoctor;
  const restart: (options?: RestartDiscordOptions) => Promise<RestartDiscordResult> = restartDiscordWithDebugPort;

  assert.equal(typeof create, 'function');
  assert.equal(typeof doctor, 'function');
  assert.equal(typeof restart, 'function');
});

test('createDiscordApiClient không restart Discord khi restartDiscord không được bật', async () => {
  const commands: string[] = [];
  const session = new FakeSession();
  const transport = new FakeTransport([target()], [session]);
  const client = await createDiscordApiClientWithDependencies({
    host: '127.0.0.1',
    port: 41829,
    authTimeoutMs: 50,
  }, {
    transport,
    env: {},
    isWsl: () => false,
    runCommand: async (command) => {
      commands.push(command);
      return { stdout: '', stderr: '' };
    },
  });

  assert.equal(typeof client.listGuilds, 'function');
  assert.deepEqual(commands, []);
  await client.close();
  assert.equal(session.closed, true);
});

test('createDiscordApiClient restartDiscord=true mới gọi restart opt-in', async () => {
  const scripts: string[] = [];
  const session = new FakeSession();
  const transport = new FakeTransport([target()], [session]);
  const client = await createDiscordApiClientWithDependencies({
    restartDiscord: true,
    port: 41829,
    authTimeoutMs: 50,
  }, {
    platform: 'linux',
    isWsl: () => true,
    runCommand: async (_command, args) => {
      const script = args[2] ?? '';
      scripts.push(script);
      if (script.includes('Get-ChildItem')) {
        return { stdout: 'C:\\Users\\tester\\AppData\\Local\\Discord\\app-1.0.9271\\Discord.exe\n', stderr: '' };
      }
      return { stdout: '', stderr: '' };
    },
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

  assert.equal(scripts.some((script) => script.includes('Stop-Process')), true);
  assert.equal(scripts.some((script) => script.includes('Start-Process') && script.includes('--remote-debugging-port=41829')), true);
  await client.close();
});
