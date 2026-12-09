import assert from 'node:assert/strict';
import test from 'node:test';
import { TargetResolutionError } from '../../src/shared/errors.ts';
import type {
  DiscordApiClient,
  DiscordChannel,
  DiscordGuild,
  DiscordRawMessage,
  DiscordThread,
  FetchMessagesParams,
} from '../../src/shared/types.ts';
import { resolveCrawlTarget } from '../../src/crawl/target.ts';

function clientFixture(input: {
  guilds?: DiscordGuild[];
  channelsByGuild?: Record<string, DiscordChannel[]>;
  dmChannels?: DiscordChannel[];
}): DiscordApiClient {
  return {
    listGuilds: async () => input.guilds ?? [],
    listGuildChannels: async (guildId: string) => input.channelsByGuild?.[guildId] ?? [],
    listDmChannels: async () => input.dmChannels ?? [],
    listActiveGuildThreads: async (_guildId: string): Promise<DiscordThread[]> => [],
    listArchivedThreads: async (_channelId: string): Promise<DiscordThread[]> => [],
    fetchMessages: async (_channelId: string, _params?: FetchMessagesParams): Promise<DiscordRawMessage[]> => [],
    close: async () => {},
  };
}

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected promise to reject');
}

test('target resolver accepts guild/channel IDs and case-insensitive names with whitespace or # prefix', async () => {
  const client = clientFixture({
    guilds: [
      { id: '100000000000000001', name: 'Product Team' },
      { id: '100000000000000002', name: 'Other' },
    ],
    channelsByGuild: {
      '100000000000000001': [
        { id: '100000000000000010', name: 'general', type: 0 },
        { id: '100000000000000011', name: 'random', type: 0 },
      ],
    },
  });

  const byName = await resolveCrawlTarget(client, {
    guild: '  product team ',
    channel: '#GENERAL ',
  });
  assert.equal(byName.guild?.id, '100000000000000001');
  assert.equal(byName.channel.id, '100000000000000010');
  assert.equal(byName.channel.guildId, '100000000000000001');

  const byId = await resolveCrawlTarget(client, {
    guild: '100000000000000001',
    channel: '100000000000000011',
  });
  assert.equal(byId.channel.name, 'random');
});

test('target resolver reports ambiguous names with all matching IDs', async () => {
  const client = clientFixture({
    guilds: [{ id: '100000000000000001', name: 'Guild' }],
    channelsByGuild: {
      '100000000000000001': [
        { id: '100000000000000010', name: 'dev', type: 0 },
        { id: '100000000000000011', name: 'DEV', type: 0 },
      ],
    },
  });

  const error = await captureRejection(resolveCrawlTarget(client, { guild: 'guild', channel: 'dev' }));
  assert.ok(error instanceof TargetResolutionError);
  assert.equal(error.code, 'AMBIGUOUS_TARGET');
  assert.match(error.message, /100000000000000010/);
  assert.match(error.message, /100000000000000011/);
});

test('target resolver reports guild and channel not found distinctly', async () => {
  const client = clientFixture({
    guilds: [{ id: '100000000000000001', name: 'Guild' }],
    channelsByGuild: {
      '100000000000000001': [{ id: '100000000000000010', name: 'dev', type: 0 }],
    },
  });

  const guildError = await captureRejection(resolveCrawlTarget(client, { guild: 'missing', channel: 'dev' }));
  assert.ok(guildError instanceof TargetResolutionError);
  assert.equal(guildError.code, 'GUILD_NOT_FOUND');

  const channelError = await captureRejection(resolveCrawlTarget(client, { guild: 'guild', channel: 'missing' }));
  assert.ok(channelError instanceof TargetResolutionError);
  assert.equal(channelError.code, 'CHANNEL_NOT_FOUND');
});

test('target resolver supports DM channels and direct channel snowflakes without --guild', async () => {
  const dmClient = clientFixture({
    dmChannels: [{ id: '100000000000000020', name: 'dm-with-alice', type: 1 }],
  });
  const dm = await resolveCrawlTarget(dmClient, { channel: ' DM-With-Alice ' });
  assert.equal(dm.guild, undefined);
  assert.equal(dm.channel.id, '100000000000000020');

  const direct = await resolveCrawlTarget(dmClient, { channel: '100000000000000999' });
  assert.equal(direct.channel.id, '100000000000000999');
  assert.equal(direct.guild, undefined);
});

test('target resolver uses a direct channel snowflake without scanning every guild', async () => {
  const client = clientFixture({});
  client.listGuilds = async () => {
    throw new Error('listGuilds must not be called for a direct channel ID');
  };

  const target = await resolveCrawlTarget(client, { channel: '100000000000000777' });
  assert.equal(target.guild, undefined);
  assert.equal(target.channel.id, '100000000000000777');
  assert.equal(target.channel.name, '100000000000000777');
});
