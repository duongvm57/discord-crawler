import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';
import { AuthCaptureError, DiscordApiError } from '../../src/shared/errors.ts';
import {
  connectDiscordCdp,
  DiscordCdpConnection,
  normalizeWebSocketUrl,
  parseDefaultRouteGateways,
  parseProcNetRouteGateways,
  parseResolvConfNameservers,
  resolveCdpHost,
  selectDiscordTarget,
  type CdpEvaluateResult,
  type CdpSession,
  type CdpTargetDescriptor,
  type CdpTransport,
} from '../../src/core/cdp-client.ts';

type EvaluateParams = Parameters<CdpSession['Runtime']['evaluate']>[0];

class FakeCdpSession implements CdpSession {
  listeners: Array<(params: unknown) => void> = [];
  evaluateCalls: EvaluateParams[] = [];
  networkEnabled = false;
  closed = false;
  evaluateHandler: (params: EvaluateParams) => Promise<CdpEvaluateResult> = async () => ({
    result: { type: 'boolean', value: true },
  });

  Network = {
    enable: async (): Promise<void> => {
      this.networkEnabled = true;
    },
  };

  Runtime = {
    evaluate: async (params: EvaluateParams): Promise<CdpEvaluateResult> => {
      this.evaluateCalls.push(params);
      return this.evaluateHandler(params);
    },
  };

  onNetworkRequestWillBeSent(listener: (params: unknown) => void): unknown {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((entry) => entry !== listener);
    };
  }

  emitRequest(url: string, headers: Record<string, string>): void {
    for (const listener of [...this.listeners]) {
      listener({
        request: {
          url,
          headers,
        },
      });
    }
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeTransport implements CdpTransport {
  listCalls: Array<{ host: string; port: number }> = [];
  connectCalls: Array<{ host: string; port: number; target: CdpTargetDescriptor }> = [];
  listError: unknown;
  connectError: unknown;
  readonly targets: CdpTargetDescriptor[];
  readonly sessions: FakeCdpSession[];

  constructor(targets: CdpTargetDescriptor[], sessions: FakeCdpSession[]) {
    this.targets = targets;
    this.sessions = sessions;
  }

  async listTargets(input: { host: string; port: number }): Promise<CdpTargetDescriptor[]> {
    this.listCalls.push(input);
    if (this.listError !== undefined) {
      throw this.listError;
    }
    return this.targets;
  }

  async connect(input: { host: string; port: number; target: CdpTargetDescriptor }): Promise<CdpSession> {
    this.connectCalls.push(input);
    if (this.connectError !== undefined) {
      throw this.connectError;
    }
    const session = this.sessions.shift();
    if (session === undefined) {
      throw new Error('No fake CDP session available');
    }
    return session;
  }
}

function discordTarget(overrides: Partial<CdpTargetDescriptor> = {}): CdpTargetDescriptor {
  return {
    id: 'target-1',
    type: 'page',
    title: 'Discord',
    url: 'https://discord.com/channels/@me',
    webSocketDebuggerUrl: 'ws://127.0.0.1:41829/devtools/page/target-1',
    ...overrides,
  };
}

function capturedAuthHeaders(): Record<string, string> {
  return {
    Authorization: 'secret-token-value',
    'X-Super-Properties': 'x-secret-value',
    'X-Discord-Locale': 'en-US',
  };
}

async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

function createDirectConnection(session: FakeCdpSession): DiscordCdpConnection {
  return new DiscordCdpConnection({
    session,
    host: '127.0.0.1',
    port: 41829,
    target: discordTarget(),
  });
}

function installCaptureOnPassiveSignal(session: FakeCdpSession, headers: Record<string, string> = capturedAuthHeaders()): void {
  session.evaluateHandler = async (params) => {
    if (params.expression.includes('dispatchEvent')) {
      session.emitRequest('https://discord.com/api/v9/users/@me', headers);
      return { result: { type: 'boolean', value: true } };
    }
    return {
      result: {
        type: 'object',
        value: {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
          body: { ok: true },
        },
      },
    };
  };
}

async function connectWithCapturedAuth(session: FakeCdpSession) {
  installCaptureOnPassiveSignal(session);
  const transport = new FakeTransport([discordTarget()], [session]);
  const connection = await connectDiscordCdp({
    host: '127.0.0.1',
    port: 41829,
    authTimeoutMs: 100,
  }, {
    transport,
    env: {},
    isWsl: () => false,
  });
  return { connection, transport };
}

test('resolveCdpHost ưu tiên explicit host và không probe fallback', async () => {
  const probes: string[] = [];
  const resolution = await resolveCdpHost({ host: '10.0.0.8', port: 41829 }, {
    env: { DISCORD_CDP_HOST: '10.0.0.9' },
    probeHost: async (host) => {
      probes.push(host);
      return true;
    },
    isWsl: () => true,
  });

  assert.equal(resolution.host, '10.0.0.8');
  assert.equal(resolution.source, 'explicit');
  assert.deepEqual(probes, []);
});

test('resolveCdpHost dùng DISCORD_CDP_HOST khi không có explicit host', async () => {
  const probes: string[] = [];
  const resolution = await resolveCdpHost({ port: 41829 }, {
    env: { DISCORD_CDP_HOST: '10.0.0.9' },
    probeHost: async (host) => {
      probes.push(host);
      return true;
    },
  });

  assert.equal(resolution.host, '10.0.0.9');
  assert.equal(resolution.source, 'explicit');
  assert.deepEqual(probes, []);
});

test('resolveCdpHost chọn 127.0.0.1 khi probe thành công', async () => {
  const resolution = await resolveCdpHost({ port: 41829 }, {
    env: {},
    probeHost: async (host) => host === '127.0.0.1',
    isWsl: () => true,
  });

  assert.equal(resolution.host, '127.0.0.1');
  assert.equal(resolution.source, 'localhost');
  assert.deepEqual(resolution.attemptedHosts, ['127.0.0.1']);
});

test('resolveCdpHost fallback Windows host qua default gateway trong WSL2', async () => {
  const resolution = await resolveCdpHost({ port: 41829 }, {
    env: {},
    probeHost: async (host) => host === '192.168.1.1',
    isWsl: () => true,
    execFile: async () => ({ stdout: 'default via 192.168.1.1 dev eth0\n', stderr: '' }),
    readFile: async () => {
      throw new Error('not used');
    },
  });

  assert.equal(resolution.host, '192.168.1.1');
  assert.equal(resolution.source, 'wsl-windows-host');
  assert.deepEqual(resolution.attemptedHosts, ['127.0.0.1', '192.168.1.1']);
});

test('resolveCdpHost fallback Windows host qua resolv.conf và bỏ nameserver loopback', async () => {
  const resolution = await resolveCdpHost({ port: 41829 }, {
    env: {},
    probeHost: async (host) => host === '10.255.255.254',
    isWsl: () => true,
    execFile: async () => {
      throw new Error('ip unavailable');
    },
    readFile: async (path) => {
      if (path === '/etc/resolv.conf') {
        return 'nameserver 127.0.0.53\nnameserver 10.255.255.254\n';
      }
      throw new Error('no proc route');
    },
  });

  assert.equal(resolution.host, '10.255.255.254');
  assert.equal(resolution.source, 'wsl-windows-host');
  assert.deepEqual(resolution.attemptedHosts, ['127.0.0.1', '10.255.255.254']);
});

test('route parsers đọc gateway hex, ip route và resolv.conf', () => {
  assert.deepEqual(parseProcNetRouteGateways('Iface\tDestination\tGateway\neth0\t00000000\t0101A8C0\t0003\n'), ['192.168.1.1']);
  assert.deepEqual(parseDefaultRouteGateways('default via 10.1.0.1 dev eth0\n'), ['10.1.0.1']);
  assert.deepEqual(parseResolvConfNameservers('nameserver 10.255.255.254\nnameserver 127.0.0.53\n'), ['10.255.255.254', '127.0.0.53']);
});

test('selectDiscordTarget chọn Discord page và loại target không hợp lệ', () => {
  const selected = selectDiscordTarget([
    discordTarget({ id: 'devtools', type: 'other' }),
    discordTarget({ id: 'blank', url: 'about:blank' }),
    discordTarget({ id: 'extension', url: 'chrome-extension://abc/index.html' }),
    discordTarget({ id: 'discordapp', url: 'https://discordapp.com/channels/@me' }),
  ]);

  assert.equal(selected?.id, 'discordapp');
  assert.equal(selectDiscordTarget([discordTarget({ webSocketDebuggerUrl: undefined })]), undefined);
});

test('connectDiscordCdp enable Network, capture auth trong RAM và executeApi qua Runtime.evaluate', async () => {
  const session = new FakeCdpSession();
  const { connection, transport } = await connectWithCapturedAuth(session);

  assert.equal(session.networkEnabled, true);
  assert.equal(connection.authCaptured, true);
  assert.equal(transport.connectCalls.length, 1);

  const response = await connection.executeApi<{ ok: boolean }>('/api/v9/users/@me');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { ok: true });
  assert.equal(response.headers['content-type'], 'application/json');

  const fetchCall = session.evaluateCalls.find((call) => call.expression.includes('window.fetch'));
  assert.notEqual(fetchCall, undefined);
  assert.equal(fetchCall?.awaitPromise, true);
  assert.equal(fetchCall?.returnByValue, true);
  assert.equal(fetchCall?.expression.includes('/api/v9/users/@me'), true);
  assert.equal(fetchCall?.expression.includes('method: "GET"'), true);
  await connection.close();
});

test('passive signal dispatch blur trước focus rồi visibilitychange', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);

  const signalCall = session.evaluateCalls.find((call) => call.expression.includes('dispatchEvent'));
  assert.notEqual(signalCall, undefined);
  const expression = signalCall?.expression ?? '';
  const blurIndex = expression.indexOf("new Event('blur')");
  const focusIndex = expression.indexOf("new Event('focus')");
  const visibilityIndex = expression.indexOf("new Event('visibilitychange')");
  assert.notEqual(blurIndex, -1);
  assert.notEqual(focusIndex, -1);
  assert.notEqual(visibilityIndex, -1);
  assert.equal(blurIndex < focusIndex, true);
  assert.equal(focusIndex < visibilityIndex, true);
  await connection.close();
});

test('passive signal pulse lặp lại cho tới khi capture Authorization rồi dừng', async () => {
  const session = new FakeCdpSession();
  let passivePulseCount = 0;
  session.evaluateHandler = async (params) => {
    if (params.expression.includes('dispatchEvent')) {
      passivePulseCount += 1;
      if (passivePulseCount === 2) {
        session.emitRequest('https://discord.com/api/v9/science', capturedAuthHeaders());
      }
    }
    return { result: { type: 'boolean', value: true } };
  };
  const connection = createDirectConnection(session);

  await connection.initialize(200, 10);

  assert.equal(connection.authCaptured, true);
  assert.equal(passivePulseCount, 2);
  await delay(30);
  assert.equal(passivePulseCount, 2);
  await connection.close();
});

test('close dừng vòng passive signal pulse khi chưa capture auth', async () => {
  const session = new FakeCdpSession();
  let passivePulseCount = 0;
  session.evaluateHandler = async (params) => {
    if (params.expression.includes('dispatchEvent')) {
      passivePulseCount += 1;
    }
    return { result: { type: 'boolean', value: true } };
  };
  const connection = createDirectConnection(session);
  const initializationPromise = connection.initialize(80, 10);

  for (let attempt = 0; attempt < 60 && passivePulseCount < 2; attempt += 1) {
    await delay(1);
  }
  assert.equal(passivePulseCount >= 2, true);
  await connection.close();
  const pulsesAtClose = passivePulseCount;

  const error = await initializationPromise.catch((caught: unknown) => caught);
  assert.equal(error instanceof AuthCaptureError, true);
  assert.equal((error as AuthCaptureError).code, 'AUTH_TIMEOUT');
  await delay(25);
  assert.equal(passivePulseCount, pulsesAtClose);
});

test('Network capture chỉ giữ Authorization và X-* từ Discord API URL', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);

  session.emitRequest('https://example.com/api/v9/users/@me', {
    Authorization: 'other-site-secret',
    'X-Other': 'other-x-secret',
  });
  session.emitRequest('https://discord.com/api/v9/users/@me', {
    Authorization: 'new-secret-token',
    'X-New': 'new-x-secret',
    Accept: 'application/json',
    Cookie: 'cookie-secret',
  });

  const headers = connection.requiredAuthHeaders();
  assert.equal(headers.authorization, 'new-secret-token');
  assert.equal(headers['x-new'], 'new-x-secret');
  assert.equal(headers.accept, undefined);
  assert.equal(headers.cookie, undefined);
  assert.equal(headers['x-other'], undefined);
  assert.equal(Object.values(headers).includes('other-site-secret'), false);
  await connection.close();
});

test('executeApi từ chối method khác GET để giữ invariant read-only', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);

  const error = await connection.executeApi('/api/v9/users/@me', 30_000, 'POST').catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_HTTP_ERROR');
  assert.equal(session.evaluateCalls.some((call) => call.expression.includes('window.fetch')), false);
  await connection.close();
});

test('auth timeout ném AUTH_TIMEOUT và connect cleanup session', async () => {
  const session = new FakeCdpSession();
  const transport = new FakeTransport([discordTarget()], [session]);

  const error = await connectDiscordCdp({
    host: '127.0.0.1',
    port: 41829,
    authTimeoutMs: 5,
  }, {
    transport,
    env: {},
    isWsl: () => false,
  }).catch((caught: unknown) => caught);

  assert.equal(error instanceof AuthCaptureError, true);
  assert.equal((error as AuthCaptureError).code, 'AUTH_TIMEOUT');
  assert.equal(session.closed, true);
  assert.equal(session.listeners.length, 0);
});

test('auth timeout bao trọn Runtime.evaluate passive signal bị treo vô hạn', async () => {
  const session = new FakeCdpSession();
  session.evaluateHandler = async () => new Promise<CdpEvaluateResult>(() => {});
  const transport = new FakeTransport([discordTarget()], [session]);
  const startedAt = Date.now();

  const error = await connectDiscordCdp({
    host: '127.0.0.1',
    port: 41829,
    authTimeoutMs: 20,
  }, {
    transport,
    env: {},
    isWsl: () => false,
  }).catch((caught: unknown) => caught);

  assert.equal(error instanceof AuthCaptureError, true);
  assert.equal((error as AuthCaptureError).code, 'AUTH_TIMEOUT');
  assert.equal(session.closed, true);
  assert.equal(session.listeners.length, 0);
  assert.equal(Date.now() - startedAt < 1_000, true);
});

test('close gỡ listener và xóa auth headers khỏi RAM', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);

  assert.equal(connection.authCaptured, true);
  assert.equal(session.listeners.length, 1);
  await connection.close();

  assert.equal(session.closed, true);
  assert.equal(session.listeners.length, 0);
  assert.equal(connection.authCaptured, false);
  const error = await Promise.resolve().then(() => connection.requiredAuthHeaders()).catch((caught: unknown) => caught);
  assert.equal(error instanceof AuthCaptureError, true);
  assert.equal((error as AuthCaptureError).code, 'AUTH_MISSING');
});

test('Runtime.evaluate node timeout được gói trong DiscordApiError', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);
  session.evaluateHandler = async () => new Promise<CdpEvaluateResult>(() => {});

  const error = await connection.evaluateExpression('never resolves', 5).catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  assert.equal((error as DiscordApiError).code, 'API_HTTP_ERROR');
  assert.equal((error as DiscordApiError).message.includes('timed out'), true);
  await connection.close();
});

test('lỗi Runtime.evaluate redact token và X-* values trong mọi serialization', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);
  const token = 'secret-token-value';
  const xSecret = 'x-secret-value';
  session.evaluateHandler = async () => {
    const error = new Error(`protocol failed bare ${token} and ${xSecret}`) as Error & {
      request?: { params?: { expression?: string } };
    };
    error.request = {
      params: {
        expression: `headers authorization=${token} x-super-properties=${xSecret}`,
      },
    };
    throw error;
  };

  const error = await connection.executeApi('/api/v9/users/@me').catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  const serialized = [
    (error as Error).message,
    (error as Error).stack ?? '',
    inspect(error, { depth: 10 }),
    JSON.stringify(error),
  ].join('\n');
  assert.equal(serialized.includes(token), false);
  assert.equal(serialized.includes(xSecret), false);
  assert.equal(serialized.includes('[REDACTED]'), true);
  await connection.close();
});

test('exceptionDetails từ Runtime.evaluate cũng redact exact captured secrets', async () => {
  const session = new FakeCdpSession();
  const { connection } = await connectWithCapturedAuth(session);
  const token = 'secret-token-value';
  const xSecret = 'x-secret-value';
  session.evaluateHandler = async () => ({
    result: { type: 'undefined' },
    exceptionDetails: {
      text: 'uncaught',
      exception: {
        description: `page failed bare ${token} and ${xSecret}`,
      },
    },
  });

  const error = await connection.executeApi('/api/v9/users/@me').catch((caught: unknown) => caught);
  assert.equal(error instanceof DiscordApiError, true);
  const serialized = [
    (error as Error).message,
    (error as Error).stack ?? '',
    inspect(error, { depth: 10 }),
    JSON.stringify(error),
  ].join('\n');
  assert.equal(serialized.includes(token), false);
  assert.equal(serialized.includes(xSecret), false);
  assert.equal(serialized.includes('[REDACTED]'), true);
  await connection.close();
});

test('explicit hostname resolve sang IP nhất quán cho HTTP listTargets và WebSocket target', async () => {
  const session = new FakeCdpSession();
  installCaptureOnPassiveSignal(session);
  const transport = new FakeTransport([discordTarget()], [session]);
  const lookups: string[] = [];

  const connection = await connectDiscordCdp({
    host: 'windows-host',
    port: 41829,
    authTimeoutMs: 100,
  }, {
    transport,
    env: {},
    isWsl: () => false,
    lookupHost: async (host) => {
      lookups.push(host);
      return { address: '192.168.50.10' };
    },
  });

  assert.deepEqual(lookups, ['windows-host']);
  assert.equal(transport.listCalls[0]?.host, '192.168.50.10');
  assert.equal(transport.connectCalls[0]?.host, '192.168.50.10');
  assert.equal(
    transport.connectCalls[0]?.target.webSocketDebuggerUrl,
    'ws://192.168.50.10:41829/devtools/page/target-1',
  );
  await connection.close();
});

test('IPv6 raw và bracket đều normalize thành WebSocket URL có bracket', async () => {
  for (const host of ['::1', '[::1]']) {
    const session = new FakeCdpSession();
    installCaptureOnPassiveSignal(session);
    const transport = new FakeTransport([discordTarget()], [session]);

    const connection = await connectDiscordCdp({
      host,
      port: 41829,
      authTimeoutMs: 100,
    }, {
      transport,
      env: {},
      isWsl: () => false,
      lookupHost: async () => {
        throw new Error('IPv6 literal must not use DNS lookup');
      },
    });

    assert.equal(transport.listCalls[0]?.host, '::1');
    assert.equal(transport.connectCalls[0]?.host, '::1');
    assert.equal(
      transport.connectCalls[0]?.target.webSocketDebuggerUrl,
      'ws://[::1]:41829/devtools/page/target-1',
    );
    await connection.close();
  }
});

test('normalizeWebSocketUrl giữ IPv6 bracket khi rewrite host và port', () => {
  assert.equal(
    normalizeWebSocketUrl('ws://127.0.0.1:1/devtools/page/target-1', '::1', 41829),
    'ws://[::1]:41829/devtools/page/target-1',
  );
  assert.equal(
    normalizeWebSocketUrl('ws://127.0.0.1:1/devtools/page/target-1', '[::1]', 41829),
    'ws://[::1]:41829/devtools/page/target-1',
  );
});

test('connectDiscordCdp báo CDP_TARGET_NOT_FOUND khi không có Discord page target', async () => {
  const transport = new FakeTransport([discordTarget({ type: 'worker' })], []);
  const error = await connectDiscordCdp({ host: '127.0.0.1', port: 41829 }, {
    transport,
    env: {},
    isWsl: () => false,
  }).catch((caught: unknown) => caught);

  assert.equal(error instanceof Error, true);
  assert.equal((error as { code?: string }).code, 'CDP_TARGET_NOT_FOUND');
});

test('connectDiscordCdp báo CDP_UNREACHABLE khi list target thất bại', async () => {
  const transport = new FakeTransport([], []);
  transport.listError = new Error('connect refused');
  const error = await connectDiscordCdp({ host: '127.0.0.1', port: 41829 }, {
    transport,
    env: {},
    isWsl: () => false,
  }).catch((caught: unknown) => caught);

  assert.equal(error instanceof Error, true);
  assert.equal((error as { code?: string }).code, 'CDP_UNREACHABLE');
  assert.equal((error as Error).message.includes('--remote-debugging-port=41829'), true);
  assert.equal((error as Error).message.includes('WSL2'), true);
});
