import { TargetResolutionError } from '../shared/errors.ts';
import type { DiscordApiClient, DiscordChannel, DiscordGuild } from '../shared/types.ts';
import { isSnowflake } from './snowflake.ts';

export interface ResolvedCrawlTarget {
  guild?: DiscordGuild;
  channel: DiscordChannel;
  guildChannels: DiscordChannel[];
}

interface NamedEntity {
  id: string;
  name: string;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

function normalizeChannelName(name: string): string {
  return normalizeName(name.startsWith('#') ? name.slice(1) : name);
}

function describeMatches(matches: readonly NamedEntity[]): string {
  return matches.map((match) => `${match.id} (${match.name})`).join(', ');
}

function resolveNamedEntity<T extends NamedEntity>(
  entities: readonly T[],
  input: string,
  entityKind: 'guild' | 'channel',
): T {
  const trimmed = input.trim();
  const byId = entities.filter((entity) => entity.id === trimmed);
  if (byId.length === 1) {
    const match = byId[0];
    if (match !== undefined) {
      return match;
    }
  }
  if (byId.length > 1) {
    throw new TargetResolutionError(
      'AMBIGUOUS_TARGET',
      `Ambiguous ${entityKind} ID "${input}" matches: ${describeMatches(byId)}`,
    );
  }

  const wantedName = entityKind === 'channel' ? normalizeChannelName(trimmed) : normalizeName(trimmed);
  const byName = entities.filter((entity) => {
    const actualName = entityKind === 'channel' ? normalizeChannelName(entity.name) : normalizeName(entity.name);
    return actualName === wantedName;
  });

  if (byName.length === 1) {
    const match = byName[0];
    if (match !== undefined) {
      return match;
    }
  }
  if (byName.length > 1) {
    throw new TargetResolutionError(
      'AMBIGUOUS_TARGET',
      `Ambiguous ${entityKind} name "${input}" matches: ${describeMatches(byName)}. Use one of the IDs instead.`,
    );
  }

  throw new TargetResolutionError(
    entityKind === 'guild' ? 'GUILD_NOT_FOUND' : 'CHANNEL_NOT_FOUND',
    entityKind === 'guild'
      ? `Guild "${input}" was not found.`
      : `Channel "${input}" was not found.`,
  );
}

function findNamedEntity<T extends NamedEntity>(
  entities: readonly T[],
  input: string,
  entityKind: 'guild' | 'channel',
): T | undefined {
  try {
    return resolveNamedEntity(entities, input, entityKind);
  } catch (error) {
    if (
      error instanceof TargetResolutionError
      && (error.code === 'GUILD_NOT_FOUND' || error.code === 'CHANNEL_NOT_FOUND')
    ) {
      return undefined;
    }
    throw error;
  }
}

export async function resolveGuildTarget(client: DiscordApiClient, input: string): Promise<DiscordGuild> {
  const guilds = await client.listGuilds();
  return resolveNamedEntity(guilds, input, 'guild');
}

export async function resolveCrawlTarget(
  client: DiscordApiClient,
  input: { guild?: string; channel: string },
): Promise<ResolvedCrawlTarget> {
  if (input.guild !== undefined && input.guild.trim() !== '') {
    const guild = await resolveGuildTarget(client, input.guild);
    const guildChannels = (await client.listGuildChannels(guild.id)).map((channel) => ({
      ...channel,
      guildId: channel.guildId ?? guild.id,
    }));
    const channel = resolveNamedEntity(guildChannels, input.channel, 'channel');
    return { guild, channel, guildChannels };
  }

  const dmChannels = await client.listDmChannels();
  const dmChannel = findNamedEntity(dmChannels, input.channel, 'channel');
  if (dmChannel !== undefined) {
    return { channel: dmChannel, guildChannels: [...dmChannels] };
  }

  const trimmedChannel = input.channel.trim();
  if (isSnowflake(trimmedChannel)) {
    return {
      channel: {
        id: trimmedChannel,
        name: trimmedChannel,
        type: 0,
      },
      guildChannels: [],
    };
  }

  throw new TargetResolutionError(
    'CHANNEL_NOT_FOUND',
    `Channel "${input.channel}" was not found in DM channels. Pass --guild to resolve a guild channel by name.`,
  );
}
