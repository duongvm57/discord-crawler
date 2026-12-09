import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CDP_PORT,
  type DiscordApiClient,
  type DiscordRawMessage,
  type DoctorOptions,
  type DoctorReport,
  type FetchMessagesParams,
  type RestartDiscordOptions,
  type RestartDiscordResult,
} from '../../src/shared/types.ts';

type ReactionsKey = Extract<keyof DiscordRawMessage, 'reactions'>;
type DiscordRawMessageOmitsReactions = [ReactionsKey] extends [never] ? true : false;

test('shared type contract exposes the expected core boundary shape', () => {
  const reactionsAbsent: DiscordRawMessageOmitsReactions = true;
  assert.equal(reactionsAbsent, true);
  assert.equal(DEFAULT_CDP_PORT, 41829);

  const client = {
    listGuilds: async () => [],
    listGuildChannels: async (_guildId: string) => [],
    listDmChannels: async () => [],
    listActiveGuildThreads: async (_guildId: string) => [],
    listArchivedThreads: async (_channelId: string, _kind?: 'public' | 'private') => [],
    fetchMessages: async (_channelId: string, _params?: FetchMessagesParams) => [],
    close: async () => {},
  } satisfies DiscordApiClient;

  assert.equal(typeof client.listGuilds, 'function');
  assert.equal(typeof client.fetchMessages, 'function');
  assert.equal(typeof client.close, 'function');
});

test('core CLI boundary types compile with exact optional metadata', () => {
  const doctorOptions: DoctorOptions = {
    host: '127.0.0.1',
    port: DEFAULT_CDP_PORT,
    restart: true,
    authTimeoutMs: 30_000,
  };
  const doctorReport: DoctorReport = {
    ok: true,
    host: '127.0.0.1',
    port: DEFAULT_CDP_PORT,
    cdpReachable: true,
    targetFound: true,
    targetTitle: 'Discord',
    authCaptured: true,
    restarted: false,
    discordPath: 'C:/Discord/Discord.exe',
    message: 'ok',
  };
  const restartOptions: RestartDiscordOptions = {
    port: DEFAULT_CDP_PORT,
    timeoutMs: 30_000,
  };
  const restartResult: RestartDiscordResult = {
    restarted: true,
    host: '127.0.0.1',
    port: DEFAULT_CDP_PORT,
    discordPath: 'C:/Discord/Discord.exe',
  };

  assert.equal(doctorOptions.port, DEFAULT_CDP_PORT);
  assert.equal(doctorReport.ok, true);
  assert.equal(restartOptions.timeoutMs, 30_000);
  assert.equal(restartResult.restarted, true);
});
