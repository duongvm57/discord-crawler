import assert from 'node:assert/strict';
import test from 'node:test';
import type { DiscordRawMessage, DiscordRawUser } from '../../src/shared/types.ts';
import {
  finalizeNormalizedMessages,
  normalizeMessages,
} from '../../src/crawl/normalizer.ts';

const channelId = '100000000000000001';

function user(id: string, username: string, globalName?: string): DiscordRawUser {
  return {
    id,
    username,
    global_name: globalName ?? null,
  };
}

function rawMessage(overrides: Partial<DiscordRawMessage> & { reactions?: unknown }): DiscordRawMessage {
  const message = {
    id: '100000000000000100',
    channel_id: channelId,
    author: user('42', 'alice', 'Alice A'),
    content: 'hello',
    timestamp: '2024-01-01T00:00:00.000Z',
    type: 0,
    ...overrides,
  };
  return message;
}

test('normalizer sorts old-to-new, resolves mentions, and preserves live/deleted reply context', () => {
  const target = rawMessage({
    id: '100000000000000010',
    content: 'first line\nsecond line <@42> in <#200>',
    mentions: [user('42', 'alice', 'Alice A')],
  });
  const liveReply = rawMessage({
    id: '100000000000000020',
    content: 'replying <@!42>',
    timestamp: '2024-01-01T00:01:00.000Z',
    mentions: [user('42', 'alice', 'Alice A')],
    message_reference: {
      message_id: target.id,
      channel_id: channelId,
      type: 0,
    },
    referenced_message: target,
  });
  const deletedReply = rawMessage({
    id: '100000000000000030',
    content: 'was it deleted?',
    timestamp: '2024-01-01T00:02:00.000Z',
    message_reference: {
      message_id: '100000000000000999',
      channel_id: channelId,
      type: 0,
    },
    referenced_message: null,
  });

  const normalized = normalizeMessages([deletedReply, liveReply, target], {
    channels: [{ id: '200', name: 'general', type: 0 }],
  });

  assert.deepEqual(normalized.map((message) => message.id), [target.id, liveReply.id, deletedReply.id]);
  assert.equal(normalized[0]?.content, 'first line\nsecond line @Alice A in #general');
  assert.equal(normalized[1]?.content, 'replying @Alice A');
  assert.equal(normalized[1]?.replyTo?.available, true);
  assert.equal(normalized[1]?.replyTo?.authorName, 'Alice A');
  assert.equal(normalized[1]?.replyTo?.excerpt, 'first line second line @Alice A in #general');
  assert.equal(normalized[2]?.replyTo?.available, false);
  assert.equal(normalized[2]?.replyTo?.messageId, '100000000000000999');
  assert.equal(normalized[0]?.rawContent, target.content);
});

test('normalizer resolves a reply target found in crawled messages when referenced_message is absent', () => {
  const original = rawMessage({
    id: '100000000000000010',
    content: 'original',
    timestamp: '2024-01-01T00:00:00.000Z',
  });
  const reply = rawMessage({
    id: '100000000000000011',
    content: 'reply',
    timestamp: '2024-01-01T00:01:00.000Z',
    message_reference: {
      message_id: original.id,
      channel_id: channelId,
      type: 0,
    },
  });

  const normalized = normalizeMessages([reply, original]);
  assert.equal(normalized[1]?.replyTo?.available, true);
  assert.equal(normalized[1]?.replyTo?.excerpt, 'original');
});

test('normalizer extracts embeds, forwarded snapshots, media candidates, and strips reactions', () => {
  const message = rawMessage({
    id: '100000000000000050',
    content: '',
    attachments: [{
      id: 'att-1',
      filename: 'photo.png',
      content_type: 'image/png',
      size: 10,
      url: 'https://cdn.example/photo.png',
    }],
    embeds: [{
      title: 'embed title',
      description: 'embed description',
      url: 'https://example.com/article',
      author: { name: 'Embed Author' },
      fields: [{ name: 'Field', value: 'Value' }],
      image: { url: 'https://cdn.example/embed.png' },
      thumbnail: { url: 'https://cdn.example/thumb.webp' },
    }],
    message_snapshots: [{
      message: {
        content: 'forwarded text',
        timestamp: '2024-01-01T00:03:00.000Z',
        attachments: [{
          id: 'forward-att',
          filename: 'notes.txt',
          content_type: 'text/plain',
          size: 4,
          url: 'https://cdn.example/notes.txt',
        }],
        embeds: [{
          title: 'forward embed',
          image: { url: 'https://cdn.example/forward.png' },
        }],
      },
    }],
    reactions: [{ emoji: { name: 'x' }, count: 2 }],
  });

  const [normalized] = normalizeMessages([message]);
  assert.ok(normalized !== undefined);
  assert.equal('reactions' in normalized, false);
  assert.equal(JSON.stringify(normalized).includes('reactions'), false);
  assert.deepEqual(normalized.media.map((asset) => asset.source), [
    'attachment',
    'embed_image',
    'embed_thumbnail',
  ]);
  assert.equal(normalized.embeds[0]?.title, 'embed title');
  assert.equal(normalized.embeds[0]?.authorName, 'Embed Author');
  assert.deepEqual(normalized.embeds[0]?.fields, [{ name: 'Field', value: 'Value' }]);
  assert.equal(normalized.forwards.length, 1);
  assert.equal(normalized.forwards[0]?.content, 'forwarded text');
  assert.deepEqual(normalized.forwards[0]?.media.map((asset) => asset.source), [
    'forward_attachment',
    'forward_embed',
  ]);
  assert.equal(normalized.forwards[0]?.embeds[0]?.title, 'forward embed');
});

test('finalization refreshes late reply and mention context across pagination batches', () => {
  const reply = rawMessage({
    id: '100000000000000020',
    content: 'late <@77>',
    timestamp: '2024-01-01T00:01:00.000Z',
    message_reference: {
      message_id: '100000000000000010',
      channel_id: channelId,
      type: 0,
    },
    referenced_message: null,
    message_snapshots: [{
      message: {
        content: 'forward for <@77>',
        timestamp: '2024-01-01T00:00:30.000Z',
      },
    }],
  });
  const original = rawMessage({
    id: '100000000000000010',
    author: user('77', 'bob', 'Bob B'),
    content: 'older answer',
    timestamp: '2024-01-01T00:00:00.000Z',
  });
  const userCache = new Map<string, DiscordRawUser>();
  const normalized = normalizeMessages([reply], { userCache });

  assert.equal(normalized[0]?.replyTo?.available, false);
  assert.equal(normalized[0]?.forwards[0]?.content, 'forward for <@77>');
  finalizeNormalizedMessages(normalized, {
    rawMessages: [reply, original],
    userCache,
  });

  assert.equal(normalized[0]?.content, 'late @Bob B');
  assert.equal(normalized[0]?.forwards[0]?.content, 'forward for @Bob B');
  assert.equal(normalized[0]?.replyTo?.available, true);
  assert.equal(normalized[0]?.replyTo?.authorName, 'Bob B');
  assert.equal(normalized[0]?.replyTo?.excerpt, 'older answer');
});
