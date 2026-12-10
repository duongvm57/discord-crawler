import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildFilteredMarkdown,
  buildIncrementalUpdatePayload,
  buildMediaUrl,
  buildSelectionSummary,
  extractMediaFilename,
  filterMessages,
  filterSelectableChannels,
  formatRangeSuffix,
  formatTimestamp,
  isSafeHttpUrl,
  monthDateRange,
  parseMessageSegments,
  resolveCrawlPreset,
  resolveDateRangeBounds,
  shiftDateRangeByMonth,
  suggestOutputName,
} from '../../src/ui/public/viewer-helpers.js';
import type { HelperChannel, HelperMessage, HelperThread } from '../../src/ui/public/viewer-helpers.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeMessage(overrides: Partial<HelperMessage>): HelperMessage {
  return {
    id: '100000000000000001',
    channelId: '900000000000000001',
    timestamp: '2025-01-02T03:04:05.000Z',
    author: {
      id: '700000000000000001',
      username: 'alice',
      displayName: 'Alice',
      bot: false,
    },
    content: '',
    rawContent: '',
    media: [],
    embeds: [],
    forwards: [],
    ...overrides,
  };
}

const messages: HelperMessage[] = [
  makeMessage({
    id: '1',
    content: 'Xin chào @Bob, xem #general nhé.',
  }),
  makeMessage({
    id: '2',
    timestamp: '2025-01-02T03:05:05.000Z',
    content: 'Reply có ảnh <script>alert(1)</script>',
    replyTo: {
      messageId: '1',
      authorName: 'Alice',
      excerpt: 'Xin chào @Bob',
      available: true,
    },
    media: [
      {
        id: 'm1',
        originalUrl: 'https://cdn.discordapp.com/attachments/1/image.png',
        filename: 'ảnh #1.png',
        isImage: true,
        status: 'downloaded',
        localPath: 'media/2_0_ảnh #1.png',
        bytes: 2048,
      },
    ],
    embeds: [
      {
        title: 'Release notes',
        description: 'Embed có payload <script>alert(1)</script>',
        url: 'https://example.com/release',
        fields: [{ name: 'Version', value: '1.0' }],
      },
    ],
  }),
  makeMessage({
    id: '3',
    timestamp: '2025-01-02T03:06:05.000Z',
    content: 'Forward một thông tin',
    forwards: [
      {
        content: 'Nội dung forward cần tìm javascript:alert(1)',
        timestamp: '2025-01-01T10:00:00.000Z',
        media: [
          {
            id: 'm2',
            originalUrl: 'https://cdn.discordapp.com/attachments/1/broken.png',
            filename: 'broken.png',
            isImage: true,
            status: 'failed',
            error: 'HTTP 404',
          },
        ],
        embeds: [{ title: 'Forwarded embed', description: 'forward description' }],
      },
    ],
  }),
  makeMessage({
    id: '4',
    timestamp: '2025-01-02T03:07:05.000Z',
    author: {
      id: '700000000000000002',
      username: 'bob',
      displayName: 'Bob',
      bot: true,
    },
    content: 'Tin nhắn khác',
    replyTo: {
      messageId: '999',
      available: false,
    },
  }),
];

test('isSafeHttpUrl chỉ chấp nhận http/https và chặn payload XSS protocol', () => {
  assert.equal(isSafeHttpUrl('https://example.com/path?x=1'), true);
  assert.equal(isSafeHttpUrl('http://localhost:41830/file.png'), true);
  assert.equal(isSafeHttpUrl('HTTPS://example.com'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('JaVaScRiPt:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHttpUrl('//example.com/protocol-relative'), false);
  assert.equal(isSafeHttpUrl('https://example.com/a b'), false);
  assert.equal(isSafeHttpUrl('https://example.com/\njavascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('<script>alert(1)</script>'), false);
});

test('extractMediaFilename lấy basename an toàn từ POSIX và Windows-like path', () => {
  assert.equal(extractMediaFilename('media/123_0_image.png'), '123_0_image.png');
  assert.equal(extractMediaFilename('media\\123_0_image.png'), '123_0_image.png');
  assert.equal(extractMediaFilename('../../secret.png'), 'secret.png');
  assert.equal(extractMediaFilename('media/ảnh #1.png'), 'ảnh #1.png');
  assert.equal(extractMediaFilename(''), undefined);
  assert.equal(extractMediaFilename(undefined), undefined);
});

test('buildMediaUrl encode exportId và filename có ký tự đặc biệt', () => {
  const url = buildMediaUrl('export/../ id', 'media/2_0_ảnh #1.png');
  assert.equal(url, '/api/exports/export%2F..%2F%20id/media/2_0_%E1%BA%A3nh%20%231.png');
  assert.equal(buildMediaUrl('', 'media/a.png'), undefined);
  assert.equal(buildMediaUrl('export', undefined), undefined);
});

test('filterMessages lọc theo query trên content, author, embed và forward', () => {
  assert.deepEqual(filterMessages(messages, { query: 'release notes' }).map((message) => message.id), ['2']);
  assert.deepEqual(filterMessages(messages, { query: 'forward description' }).map((message) => message.id), ['3']);
  assert.deepEqual(filterMessages(messages, { query: '<script>alert(1)</script>' }).map((message) => message.id), ['2']);
  assert.deepEqual(filterMessages(messages, { query: 'bob' }).map((message) => message.id), ['1', '4']);
});

test('filterMessages lọc author, media và replies', () => {
  assert.deepEqual(filterMessages(messages, { authorId: '700000000000000002' }).map((message) => message.id), ['4']);
  assert.deepEqual(filterMessages(messages, { onlyMedia: true }).map((message) => message.id), ['2', '3']);
  assert.deepEqual(filterMessages(messages, { onlyReplies: true }).map((message) => message.id), ['2', '4']);
  assert.deepEqual(filterMessages(messages, {
    authorId: '700000000000000001',
    onlyMedia: true,
    onlyReplies: true,
    query: 'reply',
  }).map((message) => message.id), ['2']);
});

test('formatTimestamp và suggestOutputName cho kết quả ổn định', () => {
  assert.equal(formatTimestamp('2025-01-02T03:04:05.000Z'), '2025-01-02 03:04 UTC');
  assert.equal(formatTimestamp('not-a-date'), 'not-a-date');
  assert.equal(suggestOutputName('Kênh Thảo Luận!!!'), 'kenh-thao-luan');
  assert.equal(suggestOutputName('###'), 'discord-export');
});

test('parseMessageSegments tách link, mention, channel và giữ text newline', () => {
  const segments = parseMessageSegments('Chào @Alice xem #general và https://example.com/a?x=1.\nDòng hai');
  assert.deepEqual(segments.map((segment) => segment.type), ['text', 'mention', 'text', 'channel', 'text', 'link', 'text']);
  assert.deepEqual(segments.map((segment) => segment.text), [
    'Chào ',
    '@Alice',
    ' xem ',
    '#general',
    ' và ',
    'https://example.com/a?x=1',
    '.\nDòng hai',
  ]);
  assert.equal(segments[5]?.href, 'https://example.com/a?x=1');
});

test('parseMessageSegments không biến javascript/data/XSS payload thành link', () => {
  const payload = '<script>alert(1)</script> javascript:alert(1) data:text/html,<b>x</b>';
  const segments = parseMessageSegments(payload);
  assert.equal(segments.every((segment) => segment.type !== 'link'), true);
  assert.equal(segments.map((segment) => segment.text).join(''), payload);
});

test('buildFilteredMarkdown giữ reply sống, reply đã xóa, embed/forward/media và không render reactions', () => {
  const polluted = messages.map((message) => ({ ...message, reactions: [{ emoji: 'x', count: 99 }] } as HelperMessage));
  const markdown = buildFilteredMarkdown({
    guildName: 'Guild **admin**',
    channelName: 'general',
    exportedAt: '2025-01-02T04:00:00.000Z',
  }, polluted);
  assert.match(markdown, /Replying to \*\*Alice\*\* \(\[#1\]\): "Xin chào @Bob"/u);
  assert.match(markdown, /tin nhắn gốc đã bị xóa \/ không khả dụng/u);
  assert.match(markdown, /Release notes/u);
  assert.match(markdown, /Nội dung forward cần tìm/u);
  assert.match(markdown, /Media đã tải/u);
  assert.match(markdown, /Media lỗi/u);
  assert.doesNotMatch(markdown, /reactions/iu);
  assert.doesNotMatch(markdown, /\{.*emoji.*\}/u);
});

test('resolveCrawlPreset map preset nhanh sang payload crawl xác định', () => {
  const nowMs = Date.parse('2025-01-31T12:00:00.000Z');
  assert.deepEqual(resolveCrawlPreset('50', nowMs), { id: '50', label: '50 tin', values: { limit: 50 } });
  assert.deepEqual(resolveCrawlPreset('200', nowMs), { id: '200', label: '200 tin', values: { limit: 200 } });
  assert.deepEqual(resolveCrawlPreset('7d', nowMs), {
    id: '7d',
    label: '7 ngày',
    values: { after: '2025-01-24T12:00:00.000Z' },
  });
  assert.deepEqual(resolveCrawlPreset('30d', nowMs), {
    id: '30d',
    label: '30 ngày',
    values: { after: '2025-01-01T12:00:00.000Z' },
  });
  assert.deepEqual(resolveCrawlPreset('all', nowMs), { id: 'all', label: 'Toàn bộ', values: {} });
  assert.equal(resolveCrawlPreset('unknown', nowMs), undefined);
});

test('resolveDateRangeBounds tính biên strict chính xác để không rơi tin ở biên ngày', () => {
  const startMs = new Date(2026, 9, 10, 0, 0, 0, 0).getTime();
  const endMs = new Date(2026, 9, 21, 0, 0, 0, 0).getTime();
  assert.deepEqual(resolveDateRangeBounds('2026-10-10', '2026-10-20'), {
    invalid: false,
    after: new Date(startMs - 1).toISOString(),
    before: new Date(endMs).toISOString(),
  });
  assert.deepEqual(resolveDateRangeBounds('2026-10-10', ''), {
    invalid: false,
    after: new Date(startMs - 1).toISOString(),
  });
  assert.deepEqual(resolveDateRangeBounds('', '2026-10-20'), {
    invalid: false,
    before: new Date(endMs).toISOString(),
  });
});

test('resolveDateRangeBounds báo lỗi rõ khi thiếu ngày, sai định dạng hoặc đảo khoảng', () => {
  assert.deepEqual(resolveDateRangeBounds('', ''), {
    invalid: true,
    error: 'Chọn ít nhất Từ ngày hoặc Đến ngày.',
  });
  assert.deepEqual(resolveDateRangeBounds('2026-10-20', '2026-10-10'), {
    invalid: true,
    error: 'Từ ngày không được lớn hơn Đến ngày.',
  });
  assert.deepEqual(resolveDateRangeBounds('2026-02-30', ''), {
    invalid: true,
    error: 'Ngày không hợp lệ, dùng định dạng YYYY-MM-DD.',
  });
});

test('resolveDateRangeBounds chặn ngày trước Discord epoch nhưng giữ 2015-01-01 hợp lệ', () => {
  assert.deepEqual(resolveDateRangeBounds('2014-01-01', '2014-01-31'), {
    invalid: true,
    error: 'Ngày phải từ 2015-01-01 trở đi (mốc Discord epoch).',
  });
  assert.deepEqual(resolveDateRangeBounds('2014-12-31', ''), {
    invalid: true,
    error: 'Ngày phải từ 2015-01-01 trở đi (mốc Discord epoch).',
  });
  const valid = resolveDateRangeBounds('2015-01-01', '2015-01-31');
  if (valid.invalid) {
    assert.fail('2015-01-01 phải là ngày hợp lệ');
  }
  const discordEpochMs = Date.parse('2015-01-01T00:00:00.000Z');
  assert.equal(Date.parse(valid.after ?? '') >= discordEpochMs, true);
  assert.equal(Date.parse(valid.before ?? '') >= discordEpochMs, true);
});

test('monthDateRange xử lý đúng tháng nhuận, không nhuận và tháng 31 ngày', () => {
  assert.deepEqual(monthDateRange(2024, 2), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(monthDateRange(2025, 2), { from: '2025-02-01', to: '2025-02-28' });
  assert.deepEqual(monthDateRange(2026, 1), { from: '2026-01-01', to: '2026-01-31' });
  assert.equal(monthDateRange(2026, 13), undefined);
});

test('shiftDateRangeByMonth dịch tháng tròn, clamp ngày cuối tháng và qua ranh giới năm', () => {
  assert.deepEqual(shiftDateRangeByMonth('2026-10-01', '2026-10-31', -1), {
    from: '2026-09-01',
    to: '2026-09-30',
  });
  assert.deepEqual(shiftDateRangeByMonth('2026-10-01', '2026-10-31', -2), {
    from: '2026-08-01',
    to: '2026-08-31',
  });
  assert.deepEqual(shiftDateRangeByMonth('2026-01-01', '2026-01-31', -1), {
    from: '2025-12-01',
    to: '2025-12-31',
  });
  assert.deepEqual(shiftDateRangeByMonth('2024-01-31', '2024-01-31', 1), {
    from: '2024-02-29',
    to: '2024-02-29',
  });
  assert.deepEqual(shiftDateRangeByMonth('2025-01-31', '2025-01-31', 1), {
    from: '2025-02-28',
    to: '2025-02-28',
  });
});

test('formatRangeSuffix nhận diện trọn tháng và các khoảng mở hoặc tùy ý', () => {
  assert.equal(formatRangeSuffix('2026-10-01', '2026-10-31'), '2026-10');
  assert.equal(formatRangeSuffix('2024-02-01', '2024-02-29'), '2024-02');
  assert.equal(formatRangeSuffix('2026-10-05', '2026-11-02'), '2026-10-05_2026-11-02');
  assert.equal(formatRangeSuffix('2026-10-05', ''), 'from-2026-10-05');
  assert.equal(formatRangeSuffix('', '2026-11-02'), 'until-2026-11-02');
  assert.equal(formatRangeSuffix('', ''), '');
});

function incrementalBundle(messages: Array<Pick<HelperMessage, 'timestamp'>>) {
  return {
    guild: { id: 'guild-1', name: 'Cú Đêm AI' },
    channel: { id: 'channel-1', name: 'ai-luoi-chat' },
    messages,
  };
}

test('buildIncrementalUpdatePayload nhận diện export trọn tháng và dùng đúng biên tháng đó', () => {
  const bounds = resolveDateRangeBounds('2026-10-01', '2026-10-31');
  if (bounds.invalid) {
    assert.fail('bounds tháng hợp lệ không được báo invalid');
  }
  assert.deepEqual(buildIncrementalUpdatePayload('ai-luoi-chat-tong-2026-10', incrementalBundle([])), {
    channel: 'channel-1',
    resume: true,
    outputName: 'ai-luoi-chat-tong-2026-10',
    guild: 'guild-1',
    after: bounds.after,
    before: bounds.before,
  });
});

test('buildIncrementalUpdatePayload nhận diện export theo khoảng ngày tùy ý', () => {
  const bounds = resolveDateRangeBounds('2026-10-05', '2026-11-02');
  if (bounds.invalid) {
    assert.fail('bounds khoảng hợp lệ không được báo invalid');
  }
  assert.deepEqual(buildIncrementalUpdatePayload('ai-luoi-chat-tong-2026-10-05_2026-11-02', incrementalBundle([])), {
    channel: 'channel-1',
    resume: true,
    outputName: 'ai-luoi-chat-tong-2026-10-05_2026-11-02',
    guild: 'guild-1',
    after: bounds.after,
    before: bounds.before,
  });
});

test('buildIncrementalUpdatePayload fallback sau mốc tin đầu export thường và resume cùng outputName', () => {
  const timestamp = '2025-01-02T03:04:05.000Z';
  assert.deepEqual(buildIncrementalUpdatePayload('ai-luoi-chat-tong', incrementalBundle([{ timestamp }])), {
    channel: 'channel-1',
    resume: true,
    outputName: 'ai-luoi-chat-tong',
    guild: 'guild-1',
    after: new Date(Date.parse(timestamp) - 1).toISOString(),
  });
  assert.equal(buildIncrementalUpdatePayload('ai-luoi-chat-tong', incrementalBundle([])), undefined);
  assert.equal(buildIncrementalUpdatePayload('ai-luoi-chat-tong', { messages: [{ timestamp }] }), undefined);
});

test('filterSelectableChannels bỏ category, giữ channel/thread và lọc theo tên hoặc id', () => {
  const channels: HelperChannel[] = [
    { id: '100', name: 'general', type: 0 },
    { id: '200', name: 'category không được chọn', type: 4 },
    { id: '300', name: 'voice-room', type: 2 },
  ];
  const threads: HelperThread[] = [
    { id: '400', name: 'release-thread', type: 11, parentId: '100' },
  ];
  assert.deepEqual(filterSelectableChannels(channels, threads, '').map((entry) => entry.id), ['100', '300', '400']);
  assert.deepEqual(filterSelectableChannels(channels, threads, 'release').map((entry) => entry.id), ['400']);
  assert.deepEqual(filterSelectableChannels(channels, threads, 'category').map((entry) => entry.id), []);
  assert.equal(filterSelectableChannels(channels, threads, '')[2]?.kind, 'thread');
});

test('buildSelectionSummary tóm tắt server channel và preset trong một dòng', () => {
  assert.equal(buildSelectionSummary({
    sourceType: 'guild',
    guildName: 'Cú Đêm AI',
    channelName: 'ai-lười-chat-tổng-🫂',
    scopeLabel: '200 tin',
    mediaLabel: 'Chỉ ảnh',
    includeThreads: true,
  }), 'Cú Đêm AI / #ai-lười-chat-tổng-🫂 · 200 tin · Chỉ ảnh · Có threads');
  assert.equal(buildSelectionSummary({
    sourceType: 'dm',
    channelName: 'Alice',
    scopeLabel: 'Tùy chỉnh',
    mediaLabel: 'Chỉ text',
    includeThreads: false,
    resume: true,
  }), 'DM / Alice · Tùy chỉnh · Chỉ text · Không threads · Chạy tiếp');
  assert.equal(buildSelectionSummary({ sourceType: 'guild' }), 'Chọn server và channel để bắt đầu crawl.');
});

test('các file static frontend tồn tại và JS pass node --check', () => {
  const publicFiles = ['index.html', 'styles.css', 'app.js', 'viewer-helpers.js'];
  for (const filename of publicFiles) {
    assert.equal(existsSync(path.join(projectRoot, 'src/ui/public', filename)), true, `${filename} phải tồn tại`);
  }
  for (const filename of ['app.js', 'viewer-helpers.js']) {
    execFileSync(process.execPath, ['--check', path.join(projectRoot, 'src/ui/public', filename)], { stdio: 'pipe' });
  }
});

test('frontend dùng đúng endpoint API trong architecture contract', () => {
  const appSource = readFileSync(path.join(projectRoot, 'src/ui/public/app.js'), 'utf8');
  for (const endpoint of [
    '/api/doctor',
    '/api/doctor/restart',
    '/api/guilds',
    '/api/dms',
    '/api/crawl',
    '/api/crawl/jobs',
    '/api/exports',
  ]) {
    assert.equal(appSource.includes(endpoint), true, `thiếu endpoint ${endpoint}`);
  }
  assert.equal(appSource.includes('/api/guilds/${encodePath(guildId)}/channels'), true);
  assert.equal(appSource.includes('/channels?threads=1'), false);
  assert.equal(appSource.includes('/events'), true);
  assert.equal(appSource.includes('/cancel'), true);
  assert.equal(appSource.includes('/markdown?download=1'), true);
  assert.equal(appSource.includes('/json?download=1'), true);
});

test('frontend không dùng innerHTML hoặc HTML injection cho dữ liệu động', () => {
  const appSource = readFileSync(path.join(projectRoot, 'src/ui/public/app.js'), 'utf8');
  const helperSource = readFileSync(path.join(projectRoot, 'src/ui/public/viewer-helpers.js'), 'utf8');
  for (const source of [appSource, helperSource]) {
    assert.doesNotMatch(source, /\.innerHTML\b/u);
    assert.doesNotMatch(source, /\.outerHTML\b/u);
    assert.doesNotMatch(source, /insertAdjacentHTML/u);
    assert.doesNotMatch(source, /document\.write/u);
    assert.doesNotMatch(source, /\beval\s*\(/u);
    assert.doesNotMatch(source, /new\s+Function\b/u);
  }
  assert.match(appSource, /document\.createElement/u);
  assert.match(appSource, /textContent/u);
  assert.match(appSource, /encodeURIComponent/u);
});

test('frontend giữ craft floor: SVG helper, không Unicode icon, không border-left một cạnh', () => {
  const html = readFileSync(path.join(projectRoot, 'src/ui/public/index.html'), 'utf8');
  const css = readFileSync(path.join(projectRoot, 'src/ui/public/styles.css'), 'utf8');
  const appSource = readFileSync(path.join(projectRoot, 'src/ui/public/app.js'), 'utf8');
  assert.match(appSource, /document\.createElementNS\(SVG_NS, 'svg'\)/u);
  assert.match(appSource, /stroke-width', '1\.75'/u);
  for (const source of [html, appSource]) {
    assert.doesNotMatch(source, /[↻↩×✓◀▶]/u);
  }
  assert.match(appSource, /'chevron-left'/u);
  assert.match(appSource, /'arrow-right'/u);
  assert.doesNotMatch(css, /border-left\s*:/u);
  assert.doesNotMatch(css, /border-right\s*:/u);
  assert.doesNotMatch(css, /box-shadow:[^;]*0\s+0\s+0/u);
  assert.match(css, /::selection/u);
  assert.match(css, /caret-color/u);
  assert.match(css, /:focus-visible/u);
  assert.match(css, /::-webkit-scrollbar/u);
  assert.match(css, /prefers-reduced-motion:\s*reduce/u);
  assert.match(css, /font-variant-numeric:\s*tabular-nums/u);
});

test('crawl workspace dùng progressive disclosure và progress banner hidden khi idle', () => {
  const html = readFileSync(path.join(projectRoot, 'src/ui/public/index.html'), 'utf8');
  assert.match(html, /<details id="advancedDetails" class="advanced-details">/u);
  assert.doesNotMatch(html, /<details[^>]*open/u);
  assert.match(html, /id="progressBanner" class="progress-banner hidden"/u);
  assert.match(html, /id="guildList" class="picker-list"/u);
  assert.match(html, /id="channelList" class="picker-list"/u);
  assert.match(html, /data-preset="200">200 tin/u);
  assert.match(html, /data-preset="range">Từ – Đến/u);
  assert.match(html, /id="dateRangePanel" class="date-range-panel hidden"/u);
  assert.match(html, /id="rangeFromInput" type="date" min="2015-01-01"/u);
  assert.match(html, /id="rangeToInput" type="date" min="2015-01-01"/u);
  assert.match(html, /aria-label="Lùi 1 tháng"/u);
  assert.match(html, /aria-label="Tiến 1 tháng"/u);
  assert.match(html, /data-icon="chevron-left"/u);
  assert.match(html, /data-icon="chevron-right"/u);
  assert.match(html, /data-icon="arrow-right"/u);
  assert.match(html, />90 ngày</u);
  assert.match(html, /data-media="images">Chỉ ảnh/u);
});

test('viewer có nút cập nhật tin mới bằng SVG refresh và trạng thái disabled ban đầu', () => {
  const html = readFileSync(path.join(projectRoot, 'src/ui/public/index.html'), 'utf8');
  const appSource = readFileSync(path.join(projectRoot, 'src/ui/public/app.js'), 'utf8');
  assert.match(html, /id="updateExportButton" class="button button-secondary button-compact" type="button" disabled data-icon="refresh"/u);
  assert.match(html, /Cập nhật tin mới/u);
  assert.match(appSource, /buildIncrementalUpdatePayload\(exportId, state\.bundle\)/u);
  assert.match(appSource, /setMode\('crawl'\)/u);
});

test('index.html có CSP self-only và nạp đúng static assets', () => {
  const html = readFileSync(path.join(projectRoot, 'src/ui/public/index.html'), 'utf8');
  assert.match(html, /Content-Security-Policy/u);
  assert.match(html, /default-src 'self'/u);
  assert.match(html, /script-src 'self'/u);
  assert.match(html, /\.\/styles\.css/u);
  assert.match(html, /\.\/app\.js/u);
});
