import { mkdir } from 'node:fs/promises';
import { DiscordApiError } from '../shared/errors.ts';
import type {
  CrawlExportBundle,
  CrawlOptions,
  DiscordApiClient,
  DiscordChannel,
  DiscordRawMessage,
  DiscordRawUser,
  DiscordThread,
  MediaAsset,
  NormalizedMessage,
} from '../shared/types.ts';
import { downloadMediaForMessages } from '../media/downloader.ts';
import {
  loadCrawlCheckpoint,
  saveCrawlCheckpoint,
  type CheckpointThreadState,
} from './checkpoint.ts';
import {
  finalizeNormalizedMessages,
  indexRawMessages,
  normalizeMessages,
  sortMessagesAscending,
} from './normalizer.ts';
import { compareSnowflakes, maxSnowflake, minSnowflake, resolveTimeBoundary } from './snowflake.ts';
import { resolveCrawlTarget } from './target.ts';

export interface PaginationWindow {
  after?: string;
  before?: string;
  limit?: number;
}

interface InternalMessageState {
  messages: NormalizedMessage[];
  seen: Set<string>;
}

interface InternalThreadState extends InternalMessageState {
  id: string;
  name: string;
  parentMessageId?: string;
  completed: boolean;
}

interface CrawlState {
  main: InternalMessageState;
  threads: Map<string, InternalThreadState>;
  oldestMessageId?: string;
  newestMessageId?: string;
}

function sortedRawById(messages: readonly DiscordRawMessage[]): DiscordRawMessage[] {
  return [...messages].sort((left, right) => compareSnowflakes(left.id, right.id));
}

function rawIdWithinRange(id: string, after: string | undefined, before: string | undefined): boolean {
  if (after !== undefined && compareSnowflakes(id, after) <= 0) {
    return false;
  }
  if (before !== undefined && compareSnowflakes(id, before) >= 0) {
    return false;
  }
  return true;
}

export async function fetchMessageWindow(
  client: DiscordApiClient,
  channelId: string,
  window: PaginationWindow,
  onBatch: (messages: DiscordRawMessage[]) => Promise<void>,
): Promise<DiscordRawMessage[]> {
  const after = window.after === undefined ? undefined : resolveTimeBoundary(window.after);
  const before = window.before === undefined ? undefined : resolveTimeBoundary(window.before);
  if (after !== undefined && before !== undefined && compareSnowflakes(after, before) >= 0) {
    return [];
  }
  const forward = after !== undefined && before === undefined;
  let cursor = forward ? after : before;
  let remaining = window.limit;
  const seen = new Set<string>();
  const collected: DiscordRawMessage[] = [];

  while (remaining === undefined || remaining > 0) {
    const requestLimit = remaining === undefined ? 100 : Math.min(100, remaining);
    if (requestLimit <= 0) {
      break;
    }

    const params: { limit: number; before?: string; after?: string } = { limit: requestLimit };
    if (forward) {
      if (cursor !== undefined) {
        params.after = cursor;
      }
    } else if (cursor !== undefined) {
      params.before = cursor;
    }

    const batch = await client.fetchMessages(channelId, params);
    if (batch.length === 0) {
      break;
    }

    const sorted = sortedRawById(batch);
    const valid: DiscordRawMessage[] = [];
    for (const message of sorted) {
      if (seen.has(message.id) || !rawIdWithinRange(message.id, after, before)) {
        continue;
      }
      seen.add(message.id);
      valid.push(message);
    }

    if (valid.length > 0) {
      collected.push(...valid);
      await onBatch(valid);
      if (remaining !== undefined) {
        remaining -= valid.length;
      }
    }

    const oldest = minSnowflake(batch.map((message) => message.id));
    const newest = maxSnowflake(batch.map((message) => message.id));
    if (oldest === undefined || newest === undefined) {
      break;
    }

    if (forward) {
      if (cursor !== undefined && compareSnowflakes(newest, cursor) <= 0) {
        break;
      }
      cursor = newest;
    } else {
      if (cursor !== undefined && compareSnowflakes(oldest, cursor) >= 0) {
        break;
      }
      cursor = oldest;
      if (after !== undefined && compareSnowflakes(oldest, after) <= 0) {
        break;
      }
    }

    if (batch.length < requestLimit) {
      break;
    }
  }

  return collected;
}

function serializedThreads(states: ReadonlyMap<string, InternalThreadState>): CheckpointThreadState[] {
  return [...states.values()].map((state) => {
    const result: CheckpointThreadState = {
      id: state.id,
      name: state.name,
      messages: sortMessagesAscending([...state.messages]),
      completed: state.completed,
    };
    if (state.parentMessageId !== undefined) {
      result.parentMessageId = state.parentMessageId;
    }
    return result;
  });
}

function eachMediaAsset(messages: readonly NormalizedMessage[], visit: (asset: MediaAsset) => void): void {
  for (const message of messages) {
    for (const asset of message.media) {
      visit(asset);
    }
    for (const forward of message.forwards) {
      for (const asset of forward.media) {
        visit(asset);
      }
    }
  }
}

function countMedia(bundleMessages: readonly NormalizedMessage[], threads: readonly CheckpointThreadState[]): {
  downloaded: number;
  failed: number;
} {
  let downloaded = 0;
  let failed = 0;
  const count = (asset: MediaAsset): void => {
    if (asset.status === 'downloaded') {
      downloaded += 1;
    } else if (asset.status === 'failed') {
      failed += 1;
    }
  };
  eachMediaAsset(bundleMessages, count);
  for (const thread of threads) {
    eachMediaAsset(thread.messages, count);
  }
  return { downloaded, failed };
}

function isForbiddenError(error: unknown): boolean {
  if (error instanceof DiscordApiError) {
    return error.code === 'API_FORBIDDEN' || error.status === 403;
  }
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 'API_FORBIDDEN';
}

function normalizeLimit(limit: number | undefined): number | undefined {
  if (limit === undefined) {
    return undefined;
  }
  return Math.max(0, Math.trunc(limit));
}

function resolvedRange(after: string | undefined, before: string | undefined): {
  after?: string;
  before?: string;
} {
  const result: { after?: string; before?: string } = {};
  if (after !== undefined) {
    result.after = resolveTimeBoundary(after);
  }
  if (before !== undefined) {
    result.before = resolveTimeBoundary(before);
  }
  return result;
}

function countExistingWithinRange(
  messages: readonly NormalizedMessage[],
  after: string | undefined,
  before: string | undefined,
): number {
  const range = resolvedRange(after, before);
  return messages.filter((message) => rawIdWithinRange(message.id, range.after, range.before)).length;
}

function filterMessagesToOptions(
  messages: readonly NormalizedMessage[],
  options: CrawlOptions,
): NormalizedMessage[] {
  const range = resolvedRange(options.after, options.before);
  return messages.filter((message) => rawIdWithinRange(message.id, range.after, range.before));
}

export async function crawlChannel(
  client: DiscordApiClient,
  options: CrawlOptions,
): Promise<CrawlExportBundle> {
  const target = await resolveCrawlTarget(client, { channel: options.channel, guild: options.guild });
  await mkdir(options.outputDir, { recursive: true });

  const checkpoint = options.resume
    ? await loadCrawlCheckpoint(options.outputDir, target.channel.id)
    : undefined;

  const checkpointMessages = filterMessagesToOptions(checkpoint?.messages ?? [], options);
  const state: CrawlState = {
    main: {
      messages: checkpointMessages,
      seen: new Set(checkpointMessages.map((message) => message.id)),
    },
    threads: new Map(),
  };
  state.oldestMessageId = minSnowflake(checkpointMessages.map((message) => message.id));
  state.newestMessageId = maxSnowflake(checkpointMessages.map((message) => message.id));

  const completedThreadIds = new Set(checkpoint?.completedThreads ?? []);
  for (const thread of checkpoint?.threads ?? []) {
    const completed = completedThreadIds.has(thread.id) || thread.completed;
    const threadMessages = filterMessagesToOptions(thread.messages, options);
    state.threads.set(thread.id, {
      id: thread.id,
      name: thread.name,
      parentMessageId: thread.parentMessageId,
      messages: threadMessages,
      seen: new Set(threadMessages.map((message) => message.id)),
      completed,
    });
    if (completed) {
      completedThreadIds.add(thread.id);
    }
  }

  const userCache = new Map<string, DiscordRawUser>();
  const messageLookup = new Map<string, DiscordRawMessage>();
  const contextChannels: DiscordChannel[] = [...target.guildChannels];
  const rawMainMessages: DiscordRawMessage[] = [];

  const persistCheckpoint = async (): Promise<void> => {
    await saveCrawlCheckpoint(options.outputDir, {
      channelId: target.channel.id,
      guildId: target.guild?.id,
      messages: sortMessagesAscending([...state.main.messages]),
      threads: serializedThreads(state.threads),
      oldestMessageId: state.oldestMessageId,
      newestMessageId: state.newestMessageId,
      completedThreads: [...completedThreadIds],
    });
  };

  const processBatch = async (
    batch: readonly DiscordRawMessage[],
    targetState: InternalMessageState,
    isMainChannel: boolean,
  ): Promise<void> => {
    indexRawMessages(batch, messageLookup);
    if (isMainChannel) {
      rawMainMessages.push(...batch);
    }

    const fresh = batch.filter((message) => !targetState.seen.has(message.id));
    if (fresh.length === 0) {
      await persistCheckpoint();
      return;
    }
    for (const message of fresh) {
      targetState.seen.add(message.id);
    }

    const normalizedBatch = normalizeMessages(fresh, {
      channels: contextChannels,
      userCache,
      messageLookup,
    });
    await downloadMediaForMessages(normalizedBatch, {
      outputDir: options.outputDir,
      mode: options.media,
      concurrency: options.mediaConcurrency,
    });

    targetState.messages.push(...normalizedBatch);
    sortMessagesAscending(targetState.messages);

    if (isMainChannel) {
      const ids = targetState.messages.map((message) => message.id);
      state.oldestMessageId = minSnowflake(ids);
      state.newestMessageId = maxSnowflake(ids);
    }
    await persistCheckpoint();
  };

  const runWindow = async (
    channelId: string,
    targetState: InternalMessageState,
    isMainChannel: boolean,
    window: PaginationWindow,
  ): Promise<number> => {
    const fetched = await fetchMessageWindow(
      client,
      channelId,
      window,
      async (batch) => {
        await processBatch(batch, targetState, isMainChannel);
      },
    );
    return fetched.length;
  };

  const totalLimit = normalizeLimit(options.limit);
  const existingMainInRange = countExistingWithinRange(state.main.messages, options.after, options.before);
  let remainingMainLimit = totalLimit === undefined ? undefined : Math.max(0, totalLimit - existingMainInRange);

  const consumeMainWindow = async (window: PaginationWindow): Promise<void> => {
    if (remainingMainLimit === 0) {
      return;
    }
    const effectiveWindow = { ...window };
    if (remainingMainLimit !== undefined) {
      effectiveWindow.limit = remainingMainLimit;
    }
    const fetchedCount = await runWindow(target.channel.id, state.main, true, effectiveWindow);
    if (remainingMainLimit !== undefined) {
      remainingMainLimit = Math.max(0, remainingMainLimit - fetchedCount);
    }
  };

  if (checkpoint !== undefined && options.after === undefined && options.before === undefined) {
    if (checkpoint.newestMessageId !== undefined) {
      await consumeMainWindow({ after: checkpoint.newestMessageId });
    }
    if (checkpoint.oldestMessageId !== undefined) {
      await consumeMainWindow({ before: checkpoint.oldestMessageId });
    }
    if (checkpoint.oldestMessageId === undefined && checkpoint.newestMessageId === undefined) {
      await consumeMainWindow({});
    }
  } else {
    const initialWindow: PaginationWindow = {};
    if (options.after !== undefined) {
      initialWindow.after = options.after;
    }
    if (options.before !== undefined) {
      initialWindow.before = options.before;
    }
    await consumeMainWindow(initialWindow);
  }

  const discoveredThreads = new Map<string, { thread: DiscordThread; parentMessageId?: string }>();
  const addThread = (thread: DiscordThread, parentMessageId?: string): void => {
    if (thread.parentId !== target.channel.id) {
      return;
    }
    const existing = discoveredThreads.get(thread.id);
    discoveredThreads.set(thread.id, {
      thread,
      parentMessageId: parentMessageId ?? existing?.parentMessageId,
    });
  };

  if (options.includeThreads) {
    if (target.guild !== undefined) {
      const activeThreads = await client.listActiveGuildThreads(target.guild.id);
      for (const thread of activeThreads) {
        addThread(thread);
      }
    }

    const archivedPublic = await client.listArchivedThreads(target.channel.id, 'public');
    for (const thread of archivedPublic) {
      addThread(thread);
    }

    try {
      const archivedPrivate = await client.listArchivedThreads(target.channel.id, 'private');
      for (const thread of archivedPrivate) {
        addThread(thread);
      }
    } catch (error) {
      if (!isForbiddenError(error)) {
        throw error;
      }
    }

    for (const message of rawMainMessages) {
      if (message.thread !== undefined) {
        addThread({
          id: message.thread.id,
          guildId: target.guild?.id,
          name: message.thread.name,
          type: message.thread.type,
          parentId: message.thread.parent_id ?? target.channel.id,
          messageCount: message.thread.message_count,
        }, message.id);
      }
    }

    for (const [threadId, discovered] of discoveredThreads) {
      const existing = state.threads.get(threadId);
      if (existing !== undefined) {
        existing.name = discovered.thread.name;
        if (discovered.parentMessageId !== undefined) {
          existing.parentMessageId = discovered.parentMessageId;
        }
      } else {
        state.threads.set(threadId, {
          id: threadId,
          name: discovered.thread.name,
          parentMessageId: discovered.parentMessageId,
          messages: [],
          seen: new Set(),
          completed: false,
        });
      }
      contextChannels.push(discovered.thread);
    }

    for (const threadState of state.threads.values()) {
      if (threadState.completed) {
        continue;
      }

      const existingThreadInRange = countExistingWithinRange(threadState.messages, options.after, options.before);
      let remainingThreadLimit = totalLimit === undefined
        ? undefined
        : Math.max(0, totalLimit - existingThreadInRange);
      const consumeThreadWindow = async (window: PaginationWindow): Promise<void> => {
        if (remainingThreadLimit === 0) {
          return;
        }
        const effectiveWindow = { ...window };
        if (remainingThreadLimit !== undefined) {
          effectiveWindow.limit = remainingThreadLimit;
        }
        const fetchedCount = await runWindow(threadState.id, threadState, false, effectiveWindow);
        if (remainingThreadLimit !== undefined) {
          remainingThreadLimit = Math.max(0, remainingThreadLimit - fetchedCount);
        }
      };

      const sortedExisting = sortMessagesAscending([...threadState.messages]);
      const oldest = minSnowflake(sortedExisting.map((message) => message.id));
      const newest = maxSnowflake(sortedExisting.map((message) => message.id));
      if (oldest !== undefined && newest !== undefined && options.after === undefined && options.before === undefined) {
        await consumeThreadWindow({ after: newest });
        await consumeThreadWindow({ before: oldest });
      } else {
        const window: PaginationWindow = {};
        if (options.after !== undefined) {
          window.after = options.after;
        }
        if (options.before !== undefined) {
          window.before = options.before;
        }
        await consumeThreadWindow(window);
      }

      threadState.completed = true;
      completedThreadIds.add(threadState.id);
      await persistCheckpoint();
    }
  }

  const allThreadStates = [...state.threads.values()];
  const allNormalized = [
    ...state.main.messages,
    ...allThreadStates.flatMap((threadState) => threadState.messages),
  ];
  const allRawMessages = [...messageLookup.values()];

  finalizeNormalizedMessages(state.main.messages, {
    rawMessages: allRawMessages,
    channels: contextChannels,
    userCache,
    allNormalizedMessages: allNormalized,
  });
  for (const threadState of allThreadStates) {
    finalizeNormalizedMessages(threadState.messages, {
      rawMessages: allRawMessages,
      channels: contextChannels,
      userCache,
      allNormalizedMessages: allNormalized,
    });
  }

  const checkpointThreads = serializedThreads(state.threads);
  const exportedThreads = options.includeThreads ? checkpointThreads : [];
  const mediaCounts = countMedia(state.main.messages, exportedThreads);
  const bundle: CrawlExportBundle = {
    exportedAt: new Date().toISOString(),
    channel: {
      id: target.channel.id,
      name: target.channel.name,
      topic: target.channel.topic ?? null,
    },
    messageCount: state.main.messages.length,
    mediaDownloaded: mediaCounts.downloaded,
    mediaFailed: mediaCounts.failed,
    messages: sortMessagesAscending([...state.main.messages]),
    threads: exportedThreads.map((thread) => {
      const result: CrawlExportBundle['threads'][number] = {
        id: thread.id,
        name: thread.name,
        messageCount: thread.messages.length,
        messages: thread.messages,
      };
      if (thread.parentMessageId !== undefined) {
        result.parentMessageId = thread.parentMessageId;
      }
      return result;
    }),
  };
  if (target.guild !== undefined) {
    bundle.guild = {
      id: target.guild.id,
      name: target.guild.name,
    };
  }

  await persistCheckpoint();
  return bundle;
}
