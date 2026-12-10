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

export type CrawlerProgressPhase = 'resolving' | 'crawling_channel' | 'downloading_media' | 'crawling_threads';

export interface CrawlerProgressUpdate {
  phase: CrawlerProgressPhase;
  messageCount: number;
  threadCount: number;
  currentThreadName?: string;
  mediaDownloaded: number;
  mediaFailed: number;
  message: string;
}

export interface CrawlDependencies {
  onProgress?: (event: CrawlerProgressUpdate) => void;
  signal?: AbortSignal;
}

export class CrawlCancelledError extends Error {
  constructor(message = 'Crawl cancelled.') {
    super(message);
    this.name = 'AbortError';
  }
}

export interface PaginationWindow {
  after?: string;
  before?: string;
  limit?: number;
  direction?: 'forward' | 'backward';
}

export interface MessageWindowResult {
  messages: DiscordRawMessage[];
  exhausted: boolean;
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

interface WindowRunResult {
  freshCount: number;
  exhausted: boolean;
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
  countTowardLimit: (message: DiscordRawMessage) => boolean = () => true,
  signal?: AbortSignal,
): Promise<MessageWindowResult> {
  const after = window.after === undefined ? undefined : resolveTimeBoundary(window.after, 'after');
  const before = window.before === undefined ? undefined : resolveTimeBoundary(window.before, 'before');
  if (after !== undefined && before !== undefined && compareSnowflakes(after, before) >= 0) {
    return { messages: [], exhausted: true };
  }
  const forward = window.direction === undefined
    ? after !== undefined && before === undefined
    : window.direction === 'forward';
  let cursor = forward ? after : before;
  let remaining = window.limit;
  const seen = new Set<string>();
  const collected: DiscordRawMessage[] = [];
  let exhausted = false;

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

    if (signal?.aborted) {
      throw new CrawlCancelledError();
    }
    const batch = await client.fetchMessages(channelId, params);
    if (batch.length === 0) {
      exhausted = true;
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
      const counted = valid.filter((message) => countTowardLimit(message)).length;
      await onBatch(valid);
      if (remaining !== undefined) {
        remaining -= counted;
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
      if (before !== undefined && compareSnowflakes(newest, before) >= 0) {
        exhausted = true;
        break;
      }
    } else {
      if (cursor !== undefined && compareSnowflakes(oldest, cursor) >= 0) {
        break;
      }
      cursor = oldest;
      if (after !== undefined && compareSnowflakes(oldest, after) <= 0) {
        exhausted = true;
        break;
      }
    }

    if (batch.length < requestLimit) {
      exhausted = true;
      break;
    }
  }

  return { messages: collected, exhausted };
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
  return error instanceof DiscordApiError
    && error.code === 'API_FORBIDDEN'
    && (error.status === undefined || error.status === 403);
}

function isIgnorableArchivedThreadsError(error: unknown): boolean {
  if (isForbiddenError(error)) {
    return true;
  }
  return error instanceof DiscordApiError
    && error.code === 'API_HTTP_ERROR'
    && (error.status === 400 || error.status === 404);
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
    result.after = resolveTimeBoundary(after, 'after');
  }
  if (before !== undefined) {
    result.before = resolveTimeBoundary(before, 'before');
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

function windowDirection(after: string | undefined, before: string | undefined): 'forward' | 'backward' {
  return after !== undefined && before === undefined ? 'forward' : 'backward';
}

function windowFromOptions(options: CrawlOptions): PaginationWindow {
  const window: PaginationWindow = {};
  if (options.after !== undefined) {
    window.after = options.after;
  }
  if (options.before !== undefined) {
    window.before = options.before;
  }
  return window;
}

function continuationWindows(
  options: CrawlOptions,
  oldestMessageId: string,
  newestMessageId: string,
): PaginationWindow[] {
  const range = resolvedRange(options.after, options.before);
  const windows: PaginationWindow[] = [];
  const forwardWindow: PaginationWindow = {
    after: newestMessageId,
    direction: 'forward',
  };
  if (options.before !== undefined) {
    forwardWindow.before = options.before;
  }
  const backwardWindow: PaginationWindow = {
    before: oldestMessageId,
    direction: 'backward',
  };
  if (options.after !== undefined) {
    backwardWindow.after = options.after;
  }

  const canScanForward = range.before === undefined || compareSnowflakes(newestMessageId, range.before) < 0;
  const canScanBackward = range.after === undefined || compareSnowflakes(range.after, oldestMessageId) < 0;
  const pushForward = (): void => {
    if (canScanForward) {
      windows.push(forwardWindow);
    }
  };
  const pushBackward = (): void => {
    if (canScanBackward) {
      windows.push(backwardWindow);
    }
  };

  if (windowDirection(options.after, options.before) === 'forward') {
    pushForward();
    pushBackward();
  } else {
    pushBackward();
    pushForward();
  }
  return windows;
}

function completedThreadForwardWindow(options: CrawlOptions, newestMessageId: string): PaginationWindow | undefined {
  const range = resolvedRange(options.after, options.before);
  let after = newestMessageId;
  if (range.after !== undefined && compareSnowflakes(range.after, newestMessageId) > 0) {
    after = range.after;
  }
  if (range.before !== undefined && compareSnowflakes(range.before, after) <= 0) {
    return undefined;
  }
  const window: PaginationWindow = { after, direction: 'forward' };
  if (range.before !== undefined) {
    window.before = range.before;
  }
  return window;
}

function resolvedUserName(user: DiscordRawUser): string {
  const globalName = user.global_name?.trim();
  return globalName !== undefined && globalName !== '' ? globalName : user.username;
}

function stringRecord(values: ReadonlyMap<string, string>): Record<string, string> {
  return Object.fromEntries([...values.entries()].sort(([left], [right]) => left.localeCompare(right)));
}

export async function crawlChannel(
  client: DiscordApiClient,
  options: CrawlOptions,
  dependencies: CrawlDependencies = {},
): Promise<CrawlExportBundle> {
  const emitProgress = (
    phase: CrawlerProgressPhase,
    message: string,
    counters: { messageCount: number; threadCount: number; mediaDownloaded: number; mediaFailed: number } = {
      messageCount: 0,
      threadCount: 0,
      mediaDownloaded: 0,
      mediaFailed: 0,
    },
    currentThreadName?: string,
  ): void => {
    if (dependencies.onProgress === undefined) {
      return;
    }
    const event: CrawlerProgressUpdate = {
      phase,
      messageCount: counters.messageCount,
      threadCount: counters.threadCount,
      mediaDownloaded: counters.mediaDownloaded,
      mediaFailed: counters.mediaFailed,
      message,
    };
    if (currentThreadName !== undefined) {
      event.currentThreadName = currentThreadName;
    }
    dependencies.onProgress(event);
  };

  if (dependencies.signal?.aborted) {
    throw new CrawlCancelledError();
  }
  emitProgress('resolving', 'Resolving crawl target.');
  const target = await resolveCrawlTarget(client, { channel: options.channel, guild: options.guild });
  emitProgress('resolving', `Resolved crawl target channel "${target.channel.name}".`);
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

  const resolvedUsers = new Map<string, string>(Object.entries(checkpoint?.resolvedUsers ?? {}));
  const resolvedChannels = new Map<string, string>(Object.entries(checkpoint?.resolvedChannels ?? {}));
  const userCache = new Map<string, DiscordRawUser>();
  for (const [userId, displayName] of resolvedUsers) {
    userCache.set(userId, { id: userId, username: displayName, global_name: displayName });
  }
  const messageLookup = new Map<string, DiscordRawMessage>();
  const contextChannels: DiscordChannel[] = [];
  const addContextChannel = (channel: DiscordChannel): void => {
    const existingIndex = contextChannels.findIndex((candidate) => candidate.id === channel.id);
    if (existingIndex >= 0) {
      contextChannels[existingIndex] = channel;
    } else {
      contextChannels.push(channel);
    }
  };
  addContextChannel(target.channel);
  for (const channel of target.guildChannels) {
    addContextChannel(channel);
  }
  for (const [channelId, channelName] of resolvedChannels) {
    if (!contextChannels.some((channel) => channel.id === channelId)) {
      addContextChannel({ id: channelId, name: channelName, type: 0 });
    }
  }
  const rawMainMessages: DiscordRawMessage[] = [];

  const rememberNormalizedAuthors = (messages: readonly NormalizedMessage[]): void => {
    for (const message of messages) {
      resolvedUsers.set(message.author.id, message.author.displayName);
      if (message.replyTo?.authorId !== undefined && message.replyTo.authorName !== undefined) {
        resolvedUsers.set(message.replyTo.authorId, message.replyTo.authorName);
      }
    }
  };

  const persistCheckpoint = async (): Promise<void> => {
    for (const [userId, user] of userCache) {
      resolvedUsers.set(userId, resolvedUserName(user));
    }
    rememberNormalizedAuthors(state.main.messages);
    for (const threadState of state.threads.values()) {
      rememberNormalizedAuthors(threadState.messages);
    }
    for (const channel of contextChannels) {
      resolvedChannels.set(channel.id, channel.name);
    }

    await saveCrawlCheckpoint(options.outputDir, {
      channelId: target.channel.id,
      guildId: target.guild?.id,
      messages: sortMessagesAscending([...state.main.messages]),
      threads: serializedThreads(state.threads),
      resolvedUsers: stringRecord(resolvedUsers),
      resolvedChannels: stringRecord(resolvedChannels),
      oldestMessageId: state.oldestMessageId,
      newestMessageId: state.newestMessageId,
      completedThreads: [...completedThreadIds],
    });
  };

  const initialMediaCounts = countMedia(
    state.main.messages,
    options.includeThreads ? serializedThreads(state.threads) : [],
  );
  let progressMediaDownloaded = initialMediaCounts.downloaded;
  let progressMediaFailed = initialMediaCounts.failed;
  const emitStateProgress = (
    phase: CrawlerProgressPhase,
    message: string,
    currentThreadName?: string,
  ): void => {
    emitProgress(phase, message, {
      messageCount: state.main.messages.length,
      threadCount: options.includeThreads ? state.threads.size : 0,
      mediaDownloaded: progressMediaDownloaded,
      mediaFailed: progressMediaFailed,
    }, currentThreadName);
  };

  const throwIfAborted = async (): Promise<void> => {
    if (!dependencies.signal?.aborted) {
      return;
    }
    await persistCheckpoint();
    throw new CrawlCancelledError();
  };

  const processBatch = async (
    batch: readonly DiscordRawMessage[],
    targetState: InternalMessageState,
    isMainChannel: boolean,
  ): Promise<number> => {
    indexRawMessages(batch, messageLookup);
    if (isMainChannel) {
      rawMainMessages.push(...batch);
    }

    const fresh = batch.filter((message) => !targetState.seen.has(message.id));
    if (fresh.length === 0) {
      await persistCheckpoint();
      return 0;
    }
    for (const message of fresh) {
      targetState.seen.add(message.id);
    }

    const normalizedBatch = normalizeMessages(fresh, {
      channels: contextChannels,
      userCache,
      messageLookup,
    });
    const currentThreadName = 'name' in targetState && typeof targetState.name === 'string'
      ? targetState.name
      : undefined;
    emitStateProgress(
      'downloading_media',
      `Downloading media for ${fresh.length} messages.`,
      currentThreadName,
    );
    await downloadMediaForMessages(normalizedBatch, {
      outputDir: options.outputDir,
      mode: options.media,
      concurrency: options.mediaConcurrency,
    });
    const batchMediaCounts = countMedia(normalizedBatch, []);
    progressMediaDownloaded += batchMediaCounts.downloaded;
    progressMediaFailed += batchMediaCounts.failed;

    targetState.messages.push(...normalizedBatch);
    sortMessagesAscending(targetState.messages);

    if (isMainChannel) {
      const ids = targetState.messages.map((message) => message.id);
      state.oldestMessageId = minSnowflake(ids);
      state.newestMessageId = maxSnowflake(ids);
    }
    await persistCheckpoint();
    emitStateProgress(
      isMainChannel ? 'crawling_channel' : 'crawling_threads',
      `Processed ${fresh.length} messages.`,
      currentThreadName,
    );
    return fresh.length;
  };

  const runWindow = async (
    channelId: string,
    targetState: InternalMessageState,
    isMainChannel: boolean,
    window: PaginationWindow,
  ): Promise<WindowRunResult> => {
    let freshCount = 0;
    try {
      const result = await fetchMessageWindow(
        client,
        channelId,
        window,
        async (batch) => {
          freshCount += await processBatch(batch, targetState, isMainChannel);
        },
        (message) => !targetState.seen.has(message.id),
        dependencies.signal,
      );
      return {
        freshCount,
        exhausted: result.exhausted,
      };
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        await persistCheckpoint();
      }
      throw error;
    }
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
    const result = await runWindow(target.channel.id, state.main, true, effectiveWindow);
    if (remainingMainLimit !== undefined) {
      remainingMainLimit = Math.max(0, remainingMainLimit - result.freshCount);
    }
  };

  emitStateProgress('crawling_channel', 'Crawling channel messages.');
  if (checkpoint !== undefined && options.after === undefined && options.before === undefined) {
    if (state.newestMessageId !== undefined) {
      await consumeMainWindow({ after: state.newestMessageId });
    }
    if (state.oldestMessageId !== undefined) {
      await consumeMainWindow({ before: state.oldestMessageId });
    }
    if (state.oldestMessageId === undefined && state.newestMessageId === undefined) {
      await consumeMainWindow({});
    }
  } else if (
    checkpointMessages.length > 0
    && state.oldestMessageId !== undefined
    && state.newestMessageId !== undefined
    && (options.after !== undefined || options.before !== undefined)
  ) {
    for (const window of continuationWindows(options, state.oldestMessageId, state.newestMessageId)) {
      await consumeMainWindow(window);
    }
  } else {
    await consumeMainWindow(windowFromOptions(options));
  }

  emitStateProgress('crawling_channel', 'Finished crawling channel messages.');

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
    const isDirectMessageTarget = target.channel.type === 1
      || target.channel.type === 3
      || target.channel.guildId === undefined;
    const canListServerThreads = !isDirectMessageTarget;
    if (canListServerThreads && target.guild !== undefined) {
      try {
        const activeThreads = await client.listActiveGuildThreads(target.guild.id);
        for (const thread of activeThreads) {
          addThread(thread);
        }
      } catch (error) {
        if (!isForbiddenError(error)) {
          throw error;
        }
      }
    }

    if (canListServerThreads) {
      for (const kind of ['public', 'private'] as const) {
        try {
          const archivedThreads = await client.listArchivedThreads(target.channel.id, kind);
          for (const thread of archivedThreads) {
            addThread(thread);
          }
        } catch (error) {
          if (!isIgnorableArchivedThreadsError(error)) {
            throw error;
          }
        }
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
      addContextChannel(discovered.thread);
    }

    for (const threadState of state.threads.values()) {
      await throwIfAborted();
      emitStateProgress('crawling_threads', `Crawling thread "${threadState.name}".`, threadState.name);
      const existingThreadInRange = countExistingWithinRange(threadState.messages, options.after, options.before);
      let remainingThreadLimit = totalLimit === undefined
        ? undefined
        : Math.max(0, totalLimit - existingThreadInRange);
      const consumeThreadWindow = async (window: PaginationWindow): Promise<WindowRunResult> => {
        if (remainingThreadLimit === 0) {
          return { freshCount: 0, exhausted: false };
        }
        const effectiveWindow = { ...window };
        if (remainingThreadLimit !== undefined) {
          effectiveWindow.limit = remainingThreadLimit;
        }
        const result = await runWindow(threadState.id, threadState, false, effectiveWindow);
        if (remainingThreadLimit !== undefined) {
          remainingThreadLimit = Math.max(0, remainingThreadLimit - result.freshCount);
        }
        return result;
      };

      const sortedExisting = sortMessagesAscending([...threadState.messages]);
      const oldest = minSnowflake(sortedExisting.map((message) => message.id));
      const newest = maxSnowflake(sortedExisting.map((message) => message.id));
      if (threadState.completed) {
        if (oldest !== undefined && newest !== undefined) {
          const window = completedThreadForwardWindow(options, newest);
          if (window !== undefined) {
            await consumeThreadWindow(window);
          }
        } else {
          const result = await consumeThreadWindow(windowFromOptions(options));
          if (!result.exhausted && windowDirection(options.after, options.before) === 'backward') {
            threadState.completed = false;
            completedThreadIds.delete(threadState.id);
          }
        }
        emitStateProgress('crawling_threads', `Finished thread "${threadState.name}".`, threadState.name);
        continue;
      }

      let exhausted = false;
      if (oldest !== undefined && newest !== undefined && options.after === undefined && options.before === undefined) {
        const newerResult = await consumeThreadWindow({ after: newest });
        const olderResult = await consumeThreadWindow({ before: oldest });
        exhausted = newerResult.exhausted && olderResult.exhausted;
      } else if (
        oldest !== undefined
        && newest !== undefined
        && (options.after !== undefined || options.before !== undefined)
      ) {
        const windows = continuationWindows(options, oldest, newest);
        let backwardExhausted = !windows.some((window) => window.direction === 'backward');
        for (const window of windows) {
          const result = await consumeThreadWindow(window);
          if (window.direction === 'backward') {
            backwardExhausted = result.exhausted;
          }
        }
        exhausted = backwardExhausted;
      } else {
        exhausted = (await consumeThreadWindow(windowFromOptions(options))).exhausted;
      }

      if (exhausted) {
        threadState.completed = true;
        completedThreadIds.add(threadState.id);
        await persistCheckpoint();
      }
      emitStateProgress('crawling_threads', `Finished thread "${threadState.name}".`, threadState.name);
    }
  }

  await throwIfAborted();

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
