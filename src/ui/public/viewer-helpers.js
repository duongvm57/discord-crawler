const TRAILING_URL_PUNCTUATION = /[.,;:!?)\]}'"”’]+$/u;

export function isSafeHttpUrl(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (trimmed === '' || /[\u0000-\u0020]/u.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function extractMediaFilename(localPath) {
  if (typeof localPath !== 'string') {
    return undefined;
  }
  const segments = localPath.split(/[\\/]/u).filter((segment) => segment !== '');
  const filename = segments.at(-1);
  return filename === undefined || filename === '.' || filename === '..' ? undefined : filename;
}

export function buildMediaUrl(exportId, localPath) {
  if (typeof exportId !== 'string' || exportId.trim() === '') {
    return undefined;
  }
  const filename = extractMediaFilename(localPath);
  if (filename === undefined) {
    return undefined;
  }
  return `/api/exports/${encodeURIComponent(exportId)}/media/${encodeURIComponent(filename)}`;
}

function asText(value) {
  return typeof value === 'string' ? value : '';
}

function embedSearchText(embed) {
  const parts = [embed?.title, embed?.description, embed?.url, embed?.authorName];
  for (const field of embed?.fields ?? []) {
    parts.push(field?.name, field?.value);
  }
  return parts.filter((part) => typeof part === 'string').join('\n');
}

function forwardSearchText(forward) {
  const parts = [forward?.content];
  for (const embed of forward?.embeds ?? []) {
    parts.push(embedSearchText(embed));
  }
  for (const asset of forward?.media ?? []) {
    parts.push(asset?.filename);
  }
  return parts.filter((part) => typeof part === 'string').join('\n');
}

function messageHasMedia(message) {
  if ((message.media ?? []).length > 0) {
    return true;
  }
  return (message.forwards ?? []).some((forward) => (forward.media ?? []).length > 0);
}

function messageMatchesQuery(message, query) {
  if (query === '') {
    return true;
  }
  const parts = [
    message.content,
    message.rawContent,
    message.author?.displayName,
    message.author?.username,
    message.threadName,
  ];
  for (const embed of message.embeds ?? []) {
    parts.push(embedSearchText(embed));
  }
  for (const forward of message.forwards ?? []) {
    parts.push(forwardSearchText(forward));
  }
  const haystack = parts.filter((part) => typeof part === 'string').join('\n').toLocaleLowerCase();
  return haystack.includes(query);
}

export function filterMessages(messages, filters = {}) {
  const query = asText(filters.query).trim().toLocaleLowerCase();
  const authorId = asText(filters.authorId).trim();
  return (Array.isArray(messages) ? messages : []).filter((message) => {
    if (authorId !== '' && message.author?.id !== authorId) {
      return false;
    }
    if (filters.onlyMedia === true && !messageHasMedia(message)) {
      return false;
    }
    if (filters.onlyReplies === true && message.replyTo === undefined) {
      return false;
    }
    return messageMatchesQuery(message, query);
  });
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function formatTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return asText(isoString);
  }
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

export function suggestOutputName(channelName) {
  const slug = asText(channelName)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug === '' ? 'discord-export' : slug;
}

function pushSegment(segments, type, text, href) {
  if (text === '') {
    return;
  }
  const previous = segments.at(-1);
  if (type === 'text' && previous?.type === 'text') {
    previous.text += text;
    return;
  }
  const segment = { type, text };
  if (href !== undefined) {
    segment.href = href;
  }
  segments.push(segment);
}

function isBoundaryCharacter(value) {
  return value === undefined || /\s/u.test(value);
}

export function parseMessageSegments(content) {
  const text = asText(content);
  const segments = [];
  const pattern = /https?:\/\/[^\s<>"'`]+|[@#][\p{L}\p{N}_.-]+/giu;
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    const token = match[0];
    const isLink = token.toLowerCase().startsWith('http');
    if (!isLink && !isBoundaryCharacter(text[index - 1])) {
      continue;
    }
    pushSegment(segments, 'text', text.slice(lastIndex, index));
    if (isLink) {
      const cleanUrl = token.replace(TRAILING_URL_PUNCTUATION, '');
      const trailing = token.slice(cleanUrl.length);
      if (isSafeHttpUrl(cleanUrl)) {
        pushSegment(segments, 'link', cleanUrl, cleanUrl);
      } else {
        pushSegment(segments, 'text', cleanUrl);
      }
      pushSegment(segments, 'text', trailing);
    } else {
      pushSegment(segments, token.startsWith('@') ? 'mention' : 'channel', token);
    }
    lastIndex = index + token.length;
  }
  pushSegment(segments, 'text', text.slice(lastIndex));
  return segments;
}

function markdownInline(value) {
  return asText(value)
    .replace(/\r\n?|\n/g, ' ')
    .replace(/[\\[\]()*_`<>#]/g, '\\$&');
}

function markdownDestination(value) {
  if (!isSafeHttpUrl(value)) {
    return undefined;
  }
  return encodeURI(value)
    .replace(/\\/g, '%5C')
    .replace(/#/g, '%23')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E');
}

function markdownQuote(text) {
  return asText(text).split('\n').map((line) => line.trim() === '' ? '>' : `> ${line.trimEnd()}`);
}

function renderMarkdownEmbed(embed, lines) {
  const title = markdownInline(embed?.title ?? embed?.url ?? 'Embed không tiêu đề');
  const url = markdownDestination(embed?.url ?? '');
  lines.push(`**Embed**: ${url === undefined ? title : `[${title}](${url})`}`);
  if (embed?.authorName !== undefined && embed.authorName !== '') {
    lines.push(`- Tác giả embed: ${markdownInline(embed.authorName)}`);
  }
  if (asText(embed?.description).trim() !== '') {
    lines.push(...markdownQuote(embed.description));
  }
  for (const field of embed?.fields ?? []) {
    lines.push(`- **${markdownInline(field?.name ?? '')}**: ${markdownInline(field?.value ?? '')}`);
  }
}

function renderMarkdownMedia(asset, lines) {
  const filename = markdownInline(asset?.filename ?? 'media');
  const originalUrl = markdownDestination(asset?.originalUrl ?? '');
  const target = originalUrl === undefined ? filename : `[${filename}](${originalUrl})`;
  if (asset?.status === 'downloaded') {
    const localPath = asText(asset.localPath);
    lines.push(`- Media đã tải: ${target}${localPath === '' ? '' : ` (\`${markdownInline(localPath)}\`)`}`);
    return;
  }
  if (asset?.status === 'failed') {
    lines.push(`- Media lỗi: ${target} — ${markdownInline(asset.error ?? 'không rõ lỗi')}`);
    return;
  }
  lines.push(`- Media chưa tải: ${target}`);
}

function renderMarkdownForward(forward, lines) {
  lines.push(`**Tin nhắn forward** · ${formatTimestamp(forward?.timestamp ?? '')}`);
  if (asText(forward?.content).trim() !== '') {
    lines.push(...markdownQuote(forward.content));
  }
  for (const embed of forward?.embeds ?? []) {
    renderMarkdownEmbed(embed, lines);
  }
  for (const asset of forward?.media ?? []) {
    renderMarkdownMedia(asset, lines);
  }
}

function compareMessages(left, right) {
  const byTime = asText(left.timestamp).localeCompare(asText(right.timestamp));
  return byTime === 0 ? asText(left.id).localeCompare(asText(right.id)) : byTime;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function resolveCrawlPreset(presetId, nowMs = Date.now()) {
  const timestamp = Number.isFinite(nowMs) ? Number(nowMs) : Date.now();
  if (presetId === '50') {
    return { id: '50', label: '50 tin', values: { limit: 50 } };
  }
  if (presetId === '200') {
    return { id: '200', label: '200 tin', values: { limit: 200 } };
  }
  if (presetId === '7d') {
    return { id: '7d', label: '7 ngày', values: { after: new Date(timestamp - 7 * DAY_MS).toISOString() } };
  }
  if (presetId === '30d') {
    return { id: '30d', label: '30 ngày', values: { after: new Date(timestamp - 30 * DAY_MS).toISOString() } };
  }
  if (presetId === 'all') {
    return { id: 'all', label: 'Toàn bộ', values: {} };
  }
  return undefined;
}

const DISCORD_EPOCH_MS = 1420070400000;
const DISCORD_EPOCH_ERROR = 'Ngày phải từ 2015-01-01 trở đi (mốc Discord epoch).';
const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;

function makeLocalDate(year, month, day) {
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

function formatDateInputValue(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function parseDateInputValue(value) {
  const text = asText(value).trim();
  if (text === '') {
    return { empty: true };
  }
  const match = DATE_INPUT_PATTERN.exec(text);
  if (match === null) {
    return { invalid: true };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = makeLocalDate(year, month, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { invalid: true };
  }
  return { empty: false, invalid: false, text, year, month, day };
}

function daysInMonth(year, month) {
  return makeLocalDate(year, month + 1, 0).getDate();
}

function shiftYearMonth(year, month, delta) {
  const monthIndex = year * 12 + month - 1 + delta;
  const targetYear = Math.floor(monthIndex / 12);
  return {
    year: targetYear,
    month: monthIndex - targetYear * 12 + 1,
  };
}

export function resolveDateRangeBounds(fromDateStr, toDateStr) {
  const fromText = asText(fromDateStr).trim();
  const toText = asText(toDateStr).trim();
  if (fromText === '' && toText === '') {
    return { invalid: true, error: 'Chọn ít nhất Từ ngày hoặc Đến ngày.' };
  }
  const from = parseDateInputValue(fromText);
  const to = parseDateInputValue(toText);
  if (from.invalid === true || to.invalid === true) {
    return { invalid: true, error: 'Ngày không hợp lệ, dùng định dạng YYYY-MM-DD.' };
  }
  if ((from.empty !== true && from.year < 2015) || (to.empty !== true && to.year < 2015)) {
    return { invalid: true, error: DISCORD_EPOCH_ERROR };
  }
  if (fromText !== '' && toText !== '' && fromText > toText) {
    return { invalid: true, error: 'Từ ngày không được lớn hơn Đến ngày.' };
  }
  const result = { invalid: false };
  if (from.empty !== true) {
    const startMs = makeLocalDate(from.year, from.month, from.day).getTime();
    result.after = new Date(Math.max(DISCORD_EPOCH_MS, startMs - 1)).toISOString();
  }
  if (to.empty !== true) {
    const endMs = makeLocalDate(to.year, to.month, to.day + 1).getTime();
    if (endMs <= DISCORD_EPOCH_MS) {
      return { invalid: true, error: DISCORD_EPOCH_ERROR };
    }
    result.before = new Date(endMs).toISOString();
  }
  return result;
}

export function monthDateRange(year, month) {
  const normalizedYear = Number(year);
  const normalizedMonth = Number(month);
  if (!Number.isInteger(normalizedYear) || !Number.isInteger(normalizedMonth) || normalizedMonth < 1 || normalizedMonth > 12) {
    return undefined;
  }
  return {
    from: formatDateInputValue(normalizedYear, normalizedMonth, 1),
    to: formatDateInputValue(normalizedYear, normalizedMonth, daysInMonth(normalizedYear, normalizedMonth)),
  };
}

function shiftDateInputValue(value, delta) {
  const parsed = parseDateInputValue(value);
  if (parsed.empty === true || parsed.invalid === true) {
    return undefined;
  }
  const target = shiftYearMonth(parsed.year, parsed.month, delta);
  const day = Math.min(parsed.day, daysInMonth(target.year, target.month));
  return formatDateInputValue(target.year, target.month, day);
}

export function shiftDateRangeByMonth(fromDateStr, toDateStr, delta) {
  if (!Number.isInteger(delta)) {
    return undefined;
  }
  const fromText = asText(fromDateStr).trim();
  const toText = asText(toDateStr).trim();
  if (fromText === '' && toText === '') {
    return undefined;
  }
  const from = fromText === '' ? '' : shiftDateInputValue(fromText, delta);
  const to = toText === '' ? '' : shiftDateInputValue(toText, delta);
  if (from === undefined || to === undefined) {
    return undefined;
  }
  return { from, to };
}

export function formatRangeSuffix(fromDateStr, toDateStr) {
  const fromText = asText(fromDateStr).trim();
  const toText = asText(toDateStr).trim();
  const from = parseDateInputValue(fromText);
  const to = parseDateInputValue(toText);
  const fromValid = from.empty !== true && from.invalid !== true;
  const toValid = to.empty !== true && to.invalid !== true;
  if (fromValid && toValid) {
    if (from.year === to.year && from.month === to.month && from.day === 1 && to.day === daysInMonth(to.year, to.month)) {
      return `${String(from.year).padStart(4, '0')}-${pad2(from.month)}`;
    }
    return `${fromText}_${toText}`;
  }
  if (fromValid) {
    return `from-${fromText}`;
  }
  if (toValid) {
    return `until-${toText}`;
  }
  return '';
}

function baseIncrementalPayload(exportId, bundle) {
  const channelId = asText(bundle?.channel?.id).trim();
  if (channelId === '') {
    return undefined;
  }
  const payload = {
    channel: channelId,
    resume: true,
    outputName: exportId,
  };
  const guildId = asText(bundle?.guild?.id).trim();
  if (guildId !== '') {
    payload.guild = guildId;
  }
  return payload;
}

function applyResolvedBounds(payload, bounds) {
  if (bounds.after !== undefined) {
    payload.after = bounds.after;
  }
  if (bounds.before !== undefined) {
    payload.before = bounds.before;
  }
  return payload;
}

function rangeFromExportId(exportId) {
  const monthMatch = /-(\d{4})-(\d{2})$/u.exec(exportId);
  if (monthMatch !== null) {
    const range = monthDateRange(Number(monthMatch[1]), Number(monthMatch[2]));
    if (range !== undefined) {
      return range;
    }
  }
  const customMatch = /-(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/u.exec(exportId);
  if (customMatch !== null) {
    return { from: customMatch[1], to: customMatch[2] };
  }
  return undefined;
}

export function buildIncrementalUpdatePayload(exportId, bundle) {
  const normalizedExportId = asText(exportId).trim();
  if (normalizedExportId === '') {
    return undefined;
  }
  const payload = baseIncrementalPayload(normalizedExportId, bundle);
  if (payload === undefined) {
    return undefined;
  }
  const range = rangeFromExportId(normalizedExportId);
  if (range !== undefined) {
    const bounds = resolveDateRangeBounds(range.from, range.to);
    if (bounds.invalid !== true) {
      return applyResolvedBounds(payload, bounds);
    }
  }
  const messages = Array.isArray(bundle?.messages) ? bundle.messages : [];
  const firstTimestamp = messages[0]?.timestamp;
  const timestampMs = Date.parse(asText(firstTimestamp));
  if (!Number.isFinite(timestampMs)) {
    return undefined;
  }
  payload.after = new Date(Math.max(DISCORD_EPOCH_MS, timestampMs - 1)).toISOString();
  return payload;
}

function selectableChannelMatches(entry, query) {
  if (query === '') {
    return true;
  }
  return asText(entry.name).toLocaleLowerCase().includes(query) || asText(entry.id).includes(query);
}

export function filterSelectableChannels(channels = [], threads = [], query = '') {
  const normalizedQuery = asText(query).trim().toLocaleLowerCase();
  const selectable = [];
  for (const channel of Array.isArray(channels) ? channels : []) {
    if (channel?.id === undefined || channel?.name === undefined || channel.type === 4) {
      continue;
    }
    selectable.push({ ...channel, kind: 'channel' });
  }
  for (const thread of Array.isArray(threads) ? threads : []) {
    if (thread?.id === undefined || thread?.name === undefined) {
      continue;
    }
    selectable.push({ ...thread, kind: 'thread' });
  }
  return selectable
    .filter((entry) => selectableChannelMatches(entry, normalizedQuery))
    .sort((left, right) => {
      const threadOrder = Number(left.kind === 'thread') - Number(right.kind === 'thread');
      return threadOrder !== 0 ? threadOrder : left.name.localeCompare(right.name, 'vi');
    });
}

export function buildSelectionSummary(selection = {}) {
  const channelName = asText(selection.channelName).trim().replace(/^#/u, '');
  const channelId = asText(selection.channelId).trim();
  if (channelName === '' && channelId === '') {
    return selection.sourceType === 'dm'
      ? 'Chọn một DM để bắt đầu crawl.'
      : 'Chọn server và channel để bắt đầu crawl.';
  }
  const sourceType = selection.sourceType === 'dm' ? 'dm' : 'guild';
  const sourceName = sourceType === 'dm' ? 'DM' : asText(selection.guildName).trim() || 'Server';
  const targetName = channelName !== '' ? channelName : channelId;
  const target = sourceType === 'dm' ? targetName : `#${targetName}`;
  const parts = [`${sourceName} / ${target}`];
  const scopeLabel = asText(selection.scopeLabel).trim();
  if (scopeLabel !== '') {
    parts.push(scopeLabel);
  }
  const mediaLabel = asText(selection.mediaLabel).trim();
  if (mediaLabel !== '') {
    parts.push(mediaLabel);
  }
  parts.push(selection.includeThreads === false ? 'Không threads' : 'Có threads');
  if (selection.resume === true) {
    parts.push('Chạy tiếp');
  }
  return parts.join(' · ');
}

export function buildFilteredMarkdown(context = {}, messages = []) {
  const orderedMessages = [...(Array.isArray(messages) ? messages : [])].sort(compareMessages);
  const lines = ['# Discord Conversation Export — phần đang lọc', ''];
  if (asText(context.guildName).trim() !== '') {
    lines.push(`- Guild: **${markdownInline(context.guildName)}**`);
  }
  if (asText(context.channelName).trim() !== '') {
    lines.push(`- Channel: **#${markdownInline(context.channelName)}**`);
  }
  if (asText(context.threadName).trim() !== '') {
    lines.push(`- Thread: **${markdownInline(context.threadName)}**`);
  }
  if (asText(context.topic).trim() !== '') {
    lines.push(`- Topic: ${markdownInline(context.topic)}`);
  }
  if (asText(context.exportedAt).trim() !== '') {
    lines.push(`- Exported at: ${context.exportedAt}`);
  }
  lines.push(`- Messages in selection: ${orderedMessages.length}`, '', '---', '');

  for (const message of orderedMessages) {
    const author = message.author ?? {};
    lines.push(`### **${markdownInline(author.displayName ?? 'unknown')}** (@${markdownInline(author.username ?? 'unknown')}) · ${formatTimestamp(message.timestamp)} · [#${markdownInline(message.id ?? '')}]`);
    if (message.replyTo !== undefined) {
      if (message.replyTo.available === false) {
        lines.push(`> Replying to ([#${markdownInline(message.replyTo.messageId ?? '')}]): [tin nhắn gốc đã bị xóa / không khả dụng]`);
      } else {
        const targetName = markdownInline(message.replyTo.authorName ?? 'unknown');
        const excerpt = markdownInline(message.replyTo.excerpt ?? '');
        lines.push(`> Replying to **${targetName}** ([#${markdownInline(message.replyTo.messageId ?? '')}]): "${excerpt}"`);
      }
    }
    if (asText(message.content).trim() !== '') {
      lines.push('', message.content);
    }
    for (const embed of message.embeds ?? []) {
      lines.push('');
      renderMarkdownEmbed(embed, lines);
    }
    for (const forward of message.forwards ?? []) {
      lines.push('');
      renderMarkdownForward(forward, lines);
    }
    if ((message.media ?? []).length > 0) {
      lines.push('');
      for (const asset of message.media ?? []) {
        renderMarkdownMedia(asset, lines);
      }
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}
