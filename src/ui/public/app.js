import {
  buildFilteredMarkdown,
  buildMediaUrl,
  filterMessages,
  formatTimestamp,
  isSafeHttpUrl,
  parseMessageSegments,
  suggestOutputName,
} from './viewer-helpers.js';

const elements = {};
const state = {
  doctor: undefined,
  exports: [],
  exportsRoot: '',
  selectedExportId: undefined,
  selectedExportDetail: undefined,
  bundle: undefined,
  mode: 'crawl',
  guilds: [],
  guildChannels: [],
  guildThreads: [],
  dms: [],
  currentJob: undefined,
  currentEventSource: undefined,
  completedExportId: undefined,
  outputNameTouched: false,
  activeThreadId: 'main',
  lightboxOpen: false,
};

const phaseLabels = new Map([
  ['starting', 'Đang khởi tạo job crawl'],
  ['resolve', 'Đang xác định guild/channel'],
  ['resolving', 'Đang xác định guild/channel'],
  ['messages', 'Đang crawl tin nhắn channel'],
  ['message_fetch', 'Đang crawl tin nhắn channel'],
  ['threads', 'Đang crawl threads'],
  ['media', 'Đang tải media về local'],
  ['export', 'Đang ghi Markdown/JSON'],
  ['exporting', 'Đang ghi Markdown/JSON'],
  ['completed', 'Crawl hoàn tất'],
]);

function byId(id) {
  return document.getElementById(id);
}

function collectElements() {
  for (const element of document.querySelectorAll('[id]')) {
    elements[element.id] = element;
  }
}

function createElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className !== undefined && className !== '') {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function clearElement(element) {
  while (element.firstChild !== null) {
    element.removeChild(element.firstChild);
  }
}

function setMessage(element, text, kind) {
  element.textContent = text;
  element.classList.remove('error', 'success');
  if (kind !== undefined) {
    element.classList.add(kind);
  }
}

function encodePath(value) {
  return encodeURIComponent(String(value));
}

async function apiJson(path, options = {}) {
  const request = {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
  };
  if (options.body !== undefined) {
    request.body = JSON.stringify(options.body);
  }
  const response = await fetch(path, request);
  const text = await response.text();
  let data = {};
  if (text !== '') {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }
  if (!response.ok) {
    const serverMessage = typeof data.error === 'string'
      ? data.error
      : typeof data.message === 'string' ? data.message : `HTTP ${response.status}`;
    throw new Error(serverMessage);
  }
  return data;
}

function jobIdOf(job) {
  return job?.id ?? job?.jobId;
}

function isActiveJobStatus(status) {
  return !['completed', 'failed', 'cancelled', 'canceled', 'error'].includes(String(status ?? '').toLowerCase());
}

function updateDoctor(report) {
  state.doctor = report;
  const reachable = report?.cdpReachable === true && report?.targetFound === true;
  elements.doctorDot.classList.remove('status-ok', 'status-error', 'status-unknown');
  elements.doctorDot.classList.add(reachable ? 'status-ok' : 'status-error');
  elements.doctorStatusText.textContent = reachable ? 'CDP đang kết nối' : 'CDP chưa sẵn sàng';
  const target = typeof report?.targetTitle === 'string' && report.targetTitle !== '' ? ` · ${report.targetTitle}` : '';
  const auth = report?.authCaptured === true ? ' · auth đã bắt trong RAM' : ' · chưa bắt được auth';
  const endpoint = report?.host !== undefined && report?.port !== undefined ? `${report.host}:${report.port}` : 'không rõ endpoint';
  elements.doctorDetailText.textContent = `${endpoint}${target}${auth}`;
}

async function loadDoctor() {
  elements.doctorDot.classList.remove('status-ok', 'status-error');
  elements.doctorDot.classList.add('status-unknown');
  elements.doctorStatusText.textContent = 'Đang kiểm tra CDP…';
  try {
    const report = await apiJson('/api/doctor');
    updateDoctor(report);
  } catch (error) {
    elements.doctorDot.classList.remove('status-ok', 'status-unknown');
    elements.doctorDot.classList.add('status-error');
    elements.doctorStatusText.textContent = 'Không kiểm tra được CDP';
    elements.doctorDetailText.textContent = error instanceof Error ? error.message : 'Lỗi không xác định';
  }
}

async function restartDoctor() {
  const confirmed = window.confirm('Thao tác này sẽ đóng Discord Desktop hiện tại và khởi động lại với CDP debug port. Bạn có chắc muốn tiếp tục?');
  if (!confirmed) {
    return;
  }
  elements.doctorRestartButton.disabled = true;
  elements.doctorStatusText.textContent = 'Đang khởi động lại Discord…';
  try {
    const report = await apiJson('/api/doctor/restart', {
      method: 'POST',
      body: { confirm: true },
    });
    updateDoctor(report);
  } catch (error) {
    elements.doctorStatusText.textContent = 'Khởi động lại thất bại';
    elements.doctorDetailText.textContent = error instanceof Error ? error.message : 'Lỗi không xác định';
  } finally {
    elements.doctorRestartButton.disabled = false;
  }
}

function setMode(mode) {
  state.mode = mode;
  const crawlActive = mode === 'crawl';
  elements.crawlModePanel.classList.toggle('hidden', !crawlActive);
  elements.viewerModePanel.classList.toggle('hidden', crawlActive);
  elements.crawlModeButton.classList.toggle('active', crawlActive);
  elements.viewerModeButton.classList.toggle('active', !crawlActive);
}

function formatCount(value) {
  return new Intl.NumberFormat('vi-VN').format(Number.isFinite(value) ? value : 0);
}

function renderExportsList() {
  clearElement(elements.exportsList);
  elements.exportsRootText.textContent = state.exportsRoot === '' ? 'Không rõ thư mục output' : state.exportsRoot;
  if (state.exports.length === 0) {
    const empty = createElement('div', 'empty-export muted-text', 'Chưa có bản export nào.');
    elements.exportsList.append(empty);
    return;
  }
  const sorted = [...state.exports].sort((left, right) => String(right.exportedAt ?? '').localeCompare(String(left.exportedAt ?? '')));
  for (const item of sorted) {
    const button = createElement('button', `export-item${item.id === state.selectedExportId ? ' active' : ''}`);
    button.type = 'button';
    button.setAttribute('role', 'listitem');

    const titleRow = createElement('div', 'export-title');
    titleRow.append(createElement('span', '', `#${item.channel?.name ?? item.id}`));
    titleRow.append(createElement('span', 'muted-text', formatTimestamp(item.exportedAt)));
    button.append(titleRow);

    button.append(createElement('div', 'export-guild', item.guild?.name ?? 'DM / không có guild'));
    const stats = createElement('div', 'export-stats');
    stats.append(createElement('span', 'stat-pill', `${formatCount(item.messageCount)} tin`));
    stats.append(createElement('span', 'stat-pill', `${formatCount(item.mediaDownloaded)} media`));
    stats.append(createElement('span', 'stat-pill', `${formatCount(item.threadCount)} threads`));
    if (item.mediaFailed > 0) {
      stats.append(createElement('span', 'stat-pill', `${formatCount(item.mediaFailed)} lỗi media`));
    }
    button.append(stats);
    button.addEventListener('click', () => {
      void openExport(item.id);
    });
    elements.exportsList.append(button);
  }
}

async function loadExports() {
  try {
    const data = await apiJson('/api/exports');
    state.exportsRoot = typeof data.outRoot === 'string' ? data.outRoot : '';
    state.exports = Array.isArray(data.exports) ? data.exports : [];
    renderExportsList();
  } catch (error) {
    elements.exportsRootText.textContent = error instanceof Error ? error.message : 'Không tải được exports';
  }
}

function optionElement(value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  return option;
}

function renderGuildOptions() {
  const filter = elements.guildFilterInput.value.trim().toLocaleLowerCase();
  const previousValue = elements.guildSelect.value;
  clearElement(elements.guildSelect);
  elements.guildSelect.append(optionElement('', state.guilds.length === 0 ? 'Chưa tải danh sách' : 'Chọn server…'));
  for (const guild of state.guilds) {
    const label = `${guild.name} (${guild.id})`;
    if (filter !== '' && !label.toLocaleLowerCase().includes(filter)) {
      continue;
    }
    elements.guildSelect.append(optionElement(guild.id, label));
  }
  if ([...elements.guildSelect.options].some((option) => option.value === previousValue)) {
    elements.guildSelect.value = previousValue;
  }
}

function channelTypeLabel(type) {
  if (type === 11 || type === 12 || type === 10) {
    return 'thread';
  }
  if (type === 2) {
    return 'voice';
  }
  if (type === 4) {
    return 'category';
  }
  return 'channel';
}

function renderChannelOptions() {
  const filter = elements.channelFilterInput.value.trim().toLocaleLowerCase();
  const previousValue = elements.channelSelect.value;
  clearElement(elements.channelSelect);
  const all = [
    ...state.guildChannels.map((channel) => ({ ...channel, kindLabel: channelTypeLabel(channel.type) })),
    ...state.guildThreads.map((thread) => ({ ...thread, kindLabel: 'thread' })),
  ];
  elements.channelSelect.append(optionElement('', all.length === 0 ? 'Chọn server trước hoặc nhập tay' : 'Chọn channel…'));
  for (const channel of all) {
    const label = `#${channel.name} · ${channel.kindLabel} · ${channel.id}`;
    if (filter !== '' && !label.toLocaleLowerCase().includes(filter)) {
      continue;
    }
    elements.channelSelect.append(optionElement(channel.id, label));
  }
  if ([...elements.channelSelect.options].some((option) => option.value === previousValue)) {
    elements.channelSelect.value = previousValue;
  }
}

function renderDmOptions() {
  const filter = elements.dmFilterInput.value.trim().toLocaleLowerCase();
  const previousValue = elements.dmSelect.value;
  clearElement(elements.dmSelect);
  elements.dmSelect.append(optionElement('', state.dms.length === 0 ? 'Chưa tải danh sách' : 'Chọn DM…'));
  for (const channel of state.dms) {
    const label = `${channel.name || channel.id} (${channel.id})`;
    if (filter !== '' && !label.toLocaleLowerCase().includes(filter)) {
      continue;
    }
    elements.dmSelect.append(optionElement(channel.id, label));
  }
  if ([...elements.dmSelect.options].some((option) => option.value === previousValue)) {
    elements.dmSelect.value = previousValue;
  }
}

async function loadGuilds() {
  elements.loadGuildsButton.disabled = true;
  try {
    const data = await apiJson('/api/guilds');
    state.guilds = Array.isArray(data.guilds) ? data.guilds : [];
    renderGuildOptions();
    setMessage(elements.crawlFormMessage, `Đã tải ${state.guilds.length} servers.`, 'success');
  } catch (error) {
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Không tải được servers', 'error');
  } finally {
    elements.loadGuildsButton.disabled = false;
  }
}

async function loadChannelsForSelectedGuild() {
  const guildId = elements.guildSelect.value;
  if (guildId === '') {
    state.guildChannels = [];
    state.guildThreads = [];
    renderChannelOptions();
    return;
  }
  elements.channelSelect.disabled = true;
  try {
    const data = await apiJson(`/api/guilds/${encodePath(guildId)}/channels?threads=1`);
    state.guildChannels = Array.isArray(data.channels) ? data.channels : [];
    state.guildThreads = Array.isArray(data.threads) ? data.threads : [];
    renderChannelOptions();
    setMessage(elements.crawlFormMessage, `Đã tải ${state.guildChannels.length} channels và ${state.guildThreads.length} threads.`, 'success');
  } catch (error) {
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Không tải được channels', 'error');
  } finally {
    elements.channelSelect.disabled = false;
  }
}

async function loadDms() {
  elements.loadDmsButton.disabled = true;
  try {
    const data = await apiJson('/api/dms');
    state.dms = Array.isArray(data.channels) ? data.channels : [];
    renderDmOptions();
    setMessage(elements.crawlFormMessage, `Đã tải ${state.dms.length} DM channels.`, 'success');
  } catch (error) {
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Không tải được DMs', 'error');
  } finally {
    elements.loadDmsButton.disabled = false;
  }
}

function selectedSourceType() {
  return document.querySelector('input[name="sourceType"]:checked')?.value ?? 'guild';
}

function updateSourceMode() {
  const isGuild = selectedSourceType() === 'guild';
  elements.guildDiscovery.classList.toggle('hidden', !isGuild);
  elements.dmDiscovery.classList.toggle('hidden', isGuild);
}

function suggestOutputFromChannelName(channelName) {
  if (state.outputNameTouched) {
    return;
  }
  const suggestion = suggestOutputName(channelName);
  elements.outputNameInput.value = suggestion;
  elements.outputNameInput.placeholder = suggestion;
}

function channelNameFromSelect(select) {
  const option = select.selectedOptions?.[0];
  if (option === undefined || select.value === '') {
    return '';
  }
  const text = option.textContent ?? '';
  const firstPart = text.split(' · ', 1)[0] ?? '';
  return firstPart.replace(/^#/u, '').replace(/\s+\([^)]*\)$/u, '');
}

function integerOrUndefined(value) {
  if (value.trim() === '') {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function syncDatetimeInput(dateInput, targetInput) {
  if (dateInput.value === '') {
    return;
  }
  const date = new Date(dateInput.value);
  if (!Number.isNaN(date.getTime())) {
    targetInput.value = date.toISOString();
  }
}

function buildCrawlPayload() {
  const sourceType = selectedSourceType();
  const channel = sourceType === 'dm'
    ? elements.dmManualInput.value.trim() || elements.dmSelect.value
    : elements.channelManualInput.value.trim() || elements.channelSelect.value;
  if (channel === '') {
    throw new Error('Vui lòng chọn hoặc nhập channel/DM cần crawl.');
  }
  const payload = {
    channel,
    format: elements.formatSelect.value,
    media: elements.mediaSelect.value,
    includeThreads: elements.includeThreadsInput.checked,
    resume: elements.resumeInput.checked,
    mediaConcurrency: integerOrUndefined(elements.mediaConcurrencyInput.value) ?? 4,
  };
  if (sourceType === 'guild') {
    const guild = elements.guildManualInput.value.trim() || elements.guildSelect.value;
    if (guild !== '') {
      payload.guild = guild;
    }
  }
  const outputName = elements.outputNameInput.value.trim();
  if (outputName !== '') {
    payload.outputName = outputName;
  }
  const limit = integerOrUndefined(elements.limitInput.value);
  if (limit !== undefined) {
    payload.limit = limit;
  }
  for (const [key, input] of [['after', elements.afterInput], ['before', elements.beforeInput]]) {
    const value = input.value.trim();
    if (value !== '') {
      payload[key] = value;
    }
  }
  return payload;
}

function closeEventSource() {
  if (state.currentEventSource !== undefined) {
    state.currentEventSource.close();
    state.currentEventSource = undefined;
  }
}

function phaseLabel(phase) {
  const key = String(phase ?? '').toLowerCase();
  return phaseLabels.get(key) ?? (key === '' ? 'Đang xử lý' : String(phase));
}

function terminalStatusClass(status) {
  const normalized = String(status ?? '').toLowerCase();
  if (normalized === 'completed') {
    return 'completed';
  }
  if (normalized === 'failed' || normalized === 'error') {
    return 'failed';
  }
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return 'cancelled';
  }
  return 'running';
}

function applyProgress(progress) {
  const status = String(progress.status ?? 'running');
  const normalizedStatus = terminalStatusClass(status);
  const active = isActiveJobStatus(status);
  elements.jobStatusBadge.textContent = status;
  elements.jobStatusBadge.className = `job-badge ${normalizedStatus}`;
  elements.jobSubtitle.textContent = progress.jobId !== undefined ? `Job ${progress.jobId}` : 'Job crawl đang chạy';
  elements.phaseText.textContent = phaseLabel(progress.phase);
  elements.statMessages.textContent = formatCount(progress.messageCount ?? 0);
  elements.statThreads.textContent = formatCount(progress.threadCount ?? 0);
  elements.statMediaDownloaded.textContent = formatCount(progress.mediaDownloaded ?? 0);
  elements.statMediaFailed.textContent = formatCount(progress.mediaFailed ?? 0);
  elements.currentThreadText.textContent = progress.currentThreadName ?? '—';
  elements.jobMessage.textContent = progress.error ?? progress.message ?? 'Đang nhận tiến độ realtime…';
  elements.progressBar.classList.toggle('indeterminate', active);
  elements.progressBar.style.width = active ? '' : status.toLowerCase() === 'completed' ? '100%' : '8%';
  elements.cancelCrawlButton.disabled = !active;
  if (!active) {
    closeEventSource();
  }
  if (status.toLowerCase() === 'completed') {
    state.completedExportId = progress.exportId;
    if (state.completedExportId !== undefined) {
      elements.openCompletedExportButton.classList.remove('hidden');
    }
    void loadExports();
  }
}

function connectJobEvents(jobId) {
  closeEventSource();
  elements.jobSubtitle.textContent = `Job ${jobId}`;
  elements.jobMessage.textContent = 'Đang kết nối SSE realtime…';
  const source = new EventSource(`/api/crawl/jobs/${encodePath(jobId)}/events`);
  state.currentEventSource = source;
  source.addEventListener('progress', (event) => {
    try {
      applyProgress(JSON.parse(event.data));
    } catch {
      elements.jobMessage.textContent = 'Nhận được sự kiện tiến độ không hợp lệ.';
    }
  });
  source.onerror = () => {
    if (state.currentEventSource === source) {
      elements.jobMessage.textContent = 'Kết nối SSE bị gián đoạn, trình duyệt đang thử nối lại…';
    }
  };
}

async function startCrawl(event) {
  event.preventDefault();
  let payload;
  try {
    payload = buildCrawlPayload();
  } catch (error) {
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Cấu hình crawl chưa hợp lệ', 'error');
    return;
  }
  elements.startCrawlButton.disabled = true;
  elements.openCompletedExportButton.classList.add('hidden');
  state.completedExportId = undefined;
  setMessage(elements.crawlFormMessage, 'Đang khởi tạo job crawl…');
  try {
    const data = await apiJson('/api/crawl', {
      method: 'POST',
      body: payload,
    });
    state.currentJob = data.job;
    const jobId = jobIdOf(data.job);
    if (jobId === undefined) {
      throw new Error('Server không trả về jobId hợp lệ.');
    }
    setMessage(elements.crawlFormMessage, 'Job crawl đã được tạo.', 'success');
    connectJobEvents(jobId);
  } catch (error) {
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Không khởi tạo được crawl', 'error');
  } finally {
    elements.startCrawlButton.disabled = false;
  }
}

async function cancelCurrentJob() {
  const jobId = jobIdOf(state.currentJob) ?? state.currentJob?.jobId ?? elements.jobSubtitle.textContent.replace(/^Job\s+/u, '');
  if (jobId === undefined || jobId === '' || jobId === 'Chưa có job nào đang chạy') {
    return;
  }
  elements.cancelCrawlButton.disabled = true;
  try {
    const data = await apiJson(`/api/crawl/jobs/${encodePath(jobId)}/cancel`, { method: 'POST', body: {} });
    state.currentJob = data.job;
    elements.jobMessage.textContent = 'Đã gửi yêu cầu hủy crawl.';
  } catch (error) {
    elements.jobMessage.textContent = error instanceof Error ? error.message : 'Không hủy được job';
    elements.cancelCrawlButton.disabled = false;
  }
}

async function restoreRunningJob() {
  try {
    const data = await apiJson('/api/crawl/jobs');
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    const active = jobs.find((job) => isActiveJobStatus(job.status));
    if (active !== undefined) {
      state.currentJob = active;
      const jobId = jobIdOf(active);
      if (jobId !== undefined) {
        connectJobEvents(jobId);
      }
      return;
    }
    if (jobs.length > 0) {
      const latest = [...jobs].sort((left, right) => String(right.updatedAt ?? right.createdAt ?? '').localeCompare(String(left.updatedAt ?? left.createdAt ?? '')))[0];
      if (latest !== undefined) {
        state.currentJob = latest;
        elements.jobSubtitle.textContent = `Job gần nhất ${jobIdOf(latest) ?? ''}`;
        elements.jobStatusBadge.textContent = latest.status ?? 'unknown';
        elements.jobStatusBadge.className = `job-badge ${terminalStatusClass(latest.status)}`;
      }
    }
  } catch {
    elements.jobMessage.textContent = 'Không khôi phục được trạng thái job khi tải trang.';
  }
}

function collectAuthors(bundle) {
  const authors = new Map();
  const addMessages = (messages) => {
    for (const message of messages ?? []) {
      if (message.author?.id !== undefined) {
        authors.set(message.author.id, message.author);
      }
    }
  };
  addMessages(bundle?.messages);
  for (const thread of bundle?.threads ?? []) {
    addMessages(thread.messages);
  }
  return [...authors.values()].sort((left, right) => left.displayName.localeCompare(right.displayName, 'vi'));
}

function currentThread() {
  if (state.activeThreadId === 'main') {
    return undefined;
  }
  return state.bundle?.threads?.find((thread) => thread.id === state.activeThreadId);
}

function currentMessages() {
  const thread = currentThread();
  return thread?.messages ?? state.bundle?.messages ?? [];
}

function currentFilters() {
  return {
    query: elements.messageSearchInput.value,
    authorId: elements.authorFilterSelect.value,
    onlyMedia: elements.onlyMediaInput.checked,
    onlyReplies: elements.onlyRepliesInput.checked,
  };
}

function renderThreadOptions(bundle) {
  clearElement(elements.threadSelect);
  elements.threadSelect.append(optionElement('main', `Channel chính (${formatCount(bundle.messages?.length ?? 0)} tin)`));
  for (const thread of bundle.threads ?? []) {
    const count = thread.messageCount ?? thread.messages?.length ?? 0;
    elements.threadSelect.append(optionElement(thread.id, `${thread.name} (${formatCount(count)} tin)`));
  }
  elements.threadSelect.value = state.activeThreadId;
  if (elements.threadSelect.value !== state.activeThreadId) {
    state.activeThreadId = 'main';
    elements.threadSelect.value = 'main';
  }
}

function renderAuthorOptions(bundle) {
  const previous = elements.authorFilterSelect.value;
  clearElement(elements.authorFilterSelect);
  elements.authorFilterSelect.append(optionElement('', 'Tất cả tác giả'));
  for (const author of collectAuthors(bundle)) {
    elements.authorFilterSelect.append(optionElement(author.id, `${author.displayName} (@${author.username})`));
  }
  elements.authorFilterSelect.value = previous;
}

function safeAnchor(url, className, text) {
  const anchor = createElement('a', className, text ?? url);
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function appendMessageContent(container, content) {
  for (const segment of parseMessageSegments(content)) {
    if (segment.type === 'link' && segment.href !== undefined && isSafeHttpUrl(segment.href)) {
      container.append(safeAnchor(segment.href, 'content-link', segment.text));
      continue;
    }
    if (segment.type === 'mention') {
      container.append(createElement('span', 'mention-token', segment.text));
      continue;
    }
    if (segment.type === 'channel') {
      container.append(createElement('span', 'channel-token', segment.text));
      continue;
    }
    container.append(document.createTextNode(segment.text));
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function openLightbox(url, asset) {
  elements.lightboxImage.src = url;
  elements.lightboxImage.alt = asset.filename ?? 'Ảnh đính kèm';
  const size = formatBytes(asset.bytes);
  elements.lightboxCaption.textContent = `${asset.filename ?? 'media'}${size === '' ? '' : ` · ${size}`}`;
  elements.lightbox.classList.remove('hidden');
  state.lightboxOpen = true;
  elements.lightboxCloseButton.focus();
}

function closeLightbox() {
  elements.lightbox.classList.add('hidden');
  elements.lightboxImage.removeAttribute('src');
  elements.lightboxCaption.textContent = '';
  state.lightboxOpen = false;
}

function appendOriginalMediaLink(container, originalUrl) {
  if (!isSafeHttpUrl(originalUrl)) {
    return;
  }
  container.append(document.createTextNode(' '));
  container.append(safeAnchor(originalUrl, '', 'link gốc'));
}

function appendMediaAssets(container, assets, exportId) {
  if ((assets ?? []).length === 0) {
    return;
  }
  const grid = createElement('div', 'media-grid');
  for (const asset of assets) {
    const mediaUrl = buildMediaUrl(exportId, asset.localPath);
    if (asset.status === 'downloaded' && asset.isImage && mediaUrl !== undefined) {
      const button = createElement('button', 'media-image-button');
      button.type = 'button';
      const image = document.createElement('img');
      image.loading = 'lazy';
      image.src = mediaUrl;
      image.alt = asset.filename ?? 'Ảnh đính kèm';
      button.append(image);
      button.addEventListener('click', () => openLightbox(mediaUrl, asset));
      grid.append(button);
      continue;
    }
    if (asset.status === 'downloaded' && mediaUrl !== undefined) {
      const fileBox = createElement('div', 'media-file');
      const link = document.createElement('a');
      link.href = mediaUrl;
      link.textContent = asset.filename ?? 'Tải tệp đã lưu';
      link.setAttribute('download', asset.filename ?? '');
      fileBox.append(link);
      fileBox.append(createElement('span', 'media-kind', `Đã tải local${asset.bytes !== undefined ? ` · ${formatBytes(asset.bytes)}` : ''}`));
      grid.append(fileBox);
      continue;
    }
    if (asset.status === 'failed') {
      const errorBox = createElement('div', 'media-error');
      errorBox.append(createElement('strong', '', `Media lỗi: ${asset.filename ?? 'không rõ tên'}`));
      errorBox.append(createElement('span', 'media-kind', asset.error ?? 'Không rõ lỗi'));
      appendOriginalMediaLink(errorBox, asset.originalUrl);
      grid.append(errorBox);
      continue;
    }
    const skippedBox = createElement('div', 'media-file');
    skippedBox.append(createElement('strong', '', asset.filename ?? 'Media chưa tải'));
    skippedBox.append(createElement('span', 'media-kind', 'Không được tải theo cấu hình crawl'));
    appendOriginalMediaLink(skippedBox, asset.originalUrl);
    grid.append(skippedBox);
  }
  container.append(grid);
}

function appendEmbed(container, embed) {
  const card = createElement('div', 'embed-card');
  const title = createElement('div', 'embed-title');
  if (embed.url !== undefined && isSafeHttpUrl(embed.url)) {
    title.append(safeAnchor(embed.url, '', embed.title ?? embed.url));
  } else {
    title.textContent = embed.title ?? 'Embed không tiêu đề';
  }
  card.append(title);
  if (embed.authorName !== undefined && embed.authorName !== '') {
    card.append(createElement('div', 'embed-author', embed.authorName));
  }
  if (embed.description !== undefined && embed.description.trim() !== '') {
    card.append(createElement('div', 'embed-description', embed.description));
  }
  if ((embed.fields ?? []).length > 0) {
    const fields = createElement('div', 'embed-fields');
    for (const field of embed.fields) {
      const item = createElement('div', 'embed-field');
      item.append(createElement('strong', '', field.name));
      item.append(createElement('div', '', field.value));
      fields.append(item);
    }
    card.append(fields);
  }
  container.append(card);
}

function appendForward(container, forward, exportId) {
  const card = createElement('div', 'forward-card');
  card.append(createElement('div', 'forward-time', `Forwarded snapshot · ${formatTimestamp(forward.timestamp)}`));
  if (forward.content.trim() !== '') {
    const content = createElement('div', 'forward-content');
    appendMessageContent(content, forward.content);
    card.append(content);
  }
  for (const embed of forward.embeds ?? []) {
    appendEmbed(card, embed);
  }
  appendMediaAssets(card, forward.media ?? [], exportId);
  container.append(card);
}

function findMessageCard(messageId) {
  for (const card of elements.messagesList.querySelectorAll('[data-message-id]')) {
    if (card.dataset.messageId === messageId) {
      return card;
    }
  }
  return undefined;
}

function scrollToMessage(messageId) {
  const target = findMessageCard(messageId);
  if (target === undefined) {
    return;
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  target.classList.add('highlighted');
  window.setTimeout(() => target.classList.remove('highlighted'), 2200);
}

function appendReplyCard(container, message) {
  const replyTo = message.replyTo;
  if (replyTo === undefined) {
    return;
  }
  if (!replyTo.available) {
    const unavailable = createElement('div', 'reply-card unavailable', `↩ [Tin nhắn gốc đã bị xóa / không khả dụng] · [#${replyTo.messageId}]`);
    container.append(unavailable);
    return;
  }
  const button = createElement('button', 'reply-card');
  button.type = 'button';
  button.append(document.createTextNode('↩ Trả lời '));
  button.append(createElement('strong', '', `@${replyTo.authorName ?? 'unknown'}`));
  button.append(document.createTextNode(`: "${replyTo.excerpt ?? ''}"`));
  button.addEventListener('click', () => scrollToMessage(replyTo.messageId));
  container.append(button);
}

function renderMessage(message, exportId, bundle) {
  const article = createElement('article', 'message-card');
  article.dataset.messageId = message.id;
  const header = createElement('div', 'message-header');
  header.append(createElement('span', 'author-name', message.author?.displayName ?? 'unknown'));
  header.append(createElement('span', 'author-username', `@${message.author?.username ?? 'unknown'}`));
  if (message.author?.bot === true) {
    header.append(createElement('span', 'bot-badge', 'BOT'));
  }
  header.append(createElement('span', 'message-time', formatTimestamp(message.timestamp)));
  header.append(createElement('span', 'message-id', `[#${message.id}]`));
  article.append(header);

  appendReplyCard(article, message);

  if ((message.content ?? '').trim() !== '') {
    const content = createElement('div', 'message-content');
    appendMessageContent(content, message.content);
    article.append(content);
  }

  for (const embed of message.embeds ?? []) {
    appendEmbed(article, embed);
  }
  for (const forward of message.forwards ?? []) {
    appendForward(article, forward, exportId);
  }
  appendMediaAssets(article, message.media ?? [], exportId);

  if (message.threadId !== undefined) {
    const thread = (bundle.threads ?? []).find((item) => item.id === message.threadId);
    if (thread !== undefined) {
      const count = thread.messageCount ?? thread.messages?.length ?? 0;
      const button = createElement('button', 'thread-open-button', `Mở thread: ${thread.name} (${formatCount(count)} tin)`);
      button.type = 'button';
      button.addEventListener('click', () => {
        state.activeThreadId = thread.id;
        elements.threadSelect.value = thread.id;
        renderMessages();
      });
      article.append(button);
    }
  }
  return article;
}

function renderMessages() {
  const bundle = state.bundle;
  const exportId = state.selectedExportId;
  clearElement(elements.messagesList);
  if (bundle === undefined || exportId === undefined) {
    return;
  }
  const filtered = filterMessages(currentMessages(), currentFilters());
  if (filtered.length === 0) {
    const empty = createElement('div', 'empty-state card');
    empty.append(createElement('h2', '', 'Không có tin nhắn khớp bộ lọc'));
    empty.append(createElement('p', '', 'Thử nới điều kiện tìm kiếm, tác giả hoặc bộ lọc media/reply.'));
    elements.messagesList.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const message of filtered) {
    fragment.append(renderMessage(message, exportId, bundle));
  }
  elements.messagesList.append(fragment);
}

function updateDownloadLinks(exportId, detail) {
  const markdownLink = elements.downloadMarkdownLink;
  const jsonLink = elements.downloadJsonLink;
  markdownLink.href = `/api/exports/${encodePath(exportId)}/markdown?download=1`;
  jsonLink.href = `/api/exports/${encodePath(exportId)}/json?download=1`;
  markdownLink.classList.toggle('hidden', detail.hasMarkdown !== true);
  jsonLink.classList.toggle('hidden', detail.hasJson !== true);
}

function renderViewer() {
  const detail = state.selectedExportDetail;
  const bundle = state.bundle;
  if (detail === undefined || bundle === undefined || state.selectedExportId === undefined) {
    return;
  }
  elements.viewerEmptyState.classList.add('hidden');
  elements.viewerContent.classList.remove('hidden');
  const guildName = bundle.guild?.name ?? 'DM / không có guild';
  const topic = bundle.channel?.topic !== undefined && bundle.channel?.topic !== null && bundle.channel.topic !== '' ? ` · ${bundle.channel.topic}` : '';
  elements.viewerTitle.textContent = `${guildName} · #${bundle.channel?.name ?? 'unknown'}`;
  elements.viewerSubtitle.textContent = `Export lúc ${formatTimestamp(bundle.exportedAt)}${topic}`;
  elements.viewerMessageCount.textContent = formatCount(bundle.messageCount ?? bundle.messages?.length ?? 0);
  elements.viewerMediaDownloaded.textContent = formatCount(bundle.mediaDownloaded ?? 0);
  elements.viewerMediaFailed.textContent = formatCount(bundle.mediaFailed ?? 0);
  elements.viewerThreadCount.textContent = formatCount(bundle.threads?.length ?? 0);
  renderAuthorOptions(bundle);
  renderThreadOptions(bundle);
  updateDownloadLinks(state.selectedExportId, detail);
  renderMessages();
}

async function openExport(exportId) {
  state.selectedExportId = exportId;
  state.activeThreadId = 'main';
  setMode('viewer');
  renderExportsList();
  elements.viewerEmptyState.classList.remove('hidden');
  elements.viewerContent.classList.add('hidden');
  elements.viewerEmptyState.querySelector('p').textContent = 'Đang tải dữ liệu export…';
  try {
    const detail = await apiJson(`/api/exports/${encodePath(exportId)}`);
    state.selectedExportDetail = detail;
    state.bundle = detail.bundle;
    renderViewer();
  } catch (error) {
    elements.viewerEmptyState.querySelector('p').textContent = error instanceof Error ? error.message : 'Không tải được export';
  }
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText !== undefined) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) {
    throw new Error('Trình duyệt không cho phép copy clipboard.');
  }
}

async function copyFullMarkdown() {
  if (state.selectedExportId === undefined) {
    return;
  }
  elements.copyFullMarkdownButton.disabled = true;
  try {
    const response = await fetch(`/api/exports/${encodePath(state.selectedExportId)}/markdown`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    await copyTextToClipboard(await response.text());
    setMessage(elements.viewerActionMessage, 'Đã copy toàn bộ Markdown vào clipboard.', 'success');
  } catch (error) {
    setMessage(elements.viewerActionMessage, error instanceof Error ? error.message : 'Không copy được Markdown', 'error');
  } finally {
    elements.copyFullMarkdownButton.disabled = false;
  }
}

async function copyFilteredMarkdown() {
  const bundle = state.bundle;
  if (bundle === undefined) {
    return;
  }
  const thread = currentThread();
  const filtered = filterMessages(currentMessages(), currentFilters());
  const markdown = buildFilteredMarkdown({
    guildName: bundle.guild?.name,
    channelName: bundle.channel?.name,
    threadName: thread?.name,
    topic: bundle.channel?.topic,
    exportedAt: bundle.exportedAt,
  }, filtered);
  try {
    await copyTextToClipboard(markdown);
    setMessage(elements.viewerActionMessage, `Đã copy ${formatCount(filtered.length)} tin nhắn đang lọc dưới dạng Markdown.`, 'success');
  } catch (error) {
    setMessage(elements.viewerActionMessage, error instanceof Error ? error.message : 'Không copy được Markdown', 'error');
  }
}

function resetViewerFilters() {
  elements.messageSearchInput.value = '';
  elements.authorFilterSelect.value = '';
  elements.onlyMediaInput.checked = false;
  elements.onlyRepliesInput.checked = false;
}

function bindEvents() {
  elements.doctorRefreshButton.addEventListener('click', () => {
    void loadDoctor();
  });
  elements.doctorRestartButton.addEventListener('click', () => {
    void restartDoctor();
  });
  elements.crawlModeButton.addEventListener('click', () => setMode('crawl'));
  elements.viewerModeButton.addEventListener('click', () => setMode('viewer'));
  elements.newCrawlButton.addEventListener('click', () => setMode('crawl'));
  elements.exportsRefreshButton.addEventListener('click', () => {
    void loadExports();
  });
  elements.loadGuildsButton.addEventListener('click', () => {
    void loadGuilds();
  });
  elements.loadDmsButton.addEventListener('click', () => {
    void loadDms();
  });
  elements.guildFilterInput.addEventListener('input', renderGuildOptions);
  elements.channelFilterInput.addEventListener('input', renderChannelOptions);
  elements.dmFilterInput.addEventListener('input', renderDmOptions);
  elements.guildSelect.addEventListener('change', () => {
    const selected = state.guilds.find((guild) => guild.id === elements.guildSelect.value);
    if (selected !== undefined) {
      elements.guildManualInput.value = selected.id;
    }
    void loadChannelsForSelectedGuild();
  });
  elements.channelSelect.addEventListener('change', () => {
    if (elements.channelSelect.value !== '') {
      elements.channelManualInput.value = elements.channelSelect.value;
      suggestOutputFromChannelName(channelNameFromSelect(elements.channelSelect));
    }
  });
  elements.outputNameInput.addEventListener('input', () => {
    state.outputNameTouched = elements.outputNameInput.value.trim() !== '';
  });
  elements.afterDateInput.addEventListener('change', () => syncDatetimeInput(elements.afterDateInput, elements.afterInput));
  elements.beforeDateInput.addEventListener('change', () => syncDatetimeInput(elements.beforeDateInput, elements.beforeInput));
  elements.channelManualInput.addEventListener('input', () => {
    if (!/^\d{15,25}$/u.test(elements.channelManualInput.value.trim())) {
      suggestOutputFromChannelName(elements.channelManualInput.value);
    }
  });
  elements.dmSelect.addEventListener('change', () => {
    if (elements.dmSelect.value !== '') {
      elements.dmManualInput.value = elements.dmSelect.value;
      suggestOutputFromChannelName(channelNameFromSelect(elements.dmSelect));
    }
  });
  elements.dmManualInput.addEventListener('input', () => {
    if (!/^\d{15,25}$/u.test(elements.dmManualInput.value.trim())) {
      suggestOutputFromChannelName(elements.dmManualInput.value);
    }
  });
  for (const radio of document.querySelectorAll('input[name="sourceType"]')) {
    radio.addEventListener('change', updateSourceMode);
  }
  elements.crawlForm.addEventListener('submit', (event) => {
    void startCrawl(event);
  });
  elements.cancelCrawlButton.addEventListener('click', () => {
    void cancelCurrentJob();
  });
  elements.openCompletedExportButton.addEventListener('click', () => {
    if (state.completedExportId !== undefined) {
      void openExport(state.completedExportId);
    }
  });
  elements.messageSearchInput.addEventListener('input', renderMessages);
  elements.authorFilterSelect.addEventListener('change', renderMessages);
  elements.onlyMediaInput.addEventListener('change', renderMessages);
  elements.onlyRepliesInput.addEventListener('change', renderMessages);
  elements.threadSelect.addEventListener('change', () => {
    state.activeThreadId = elements.threadSelect.value;
    renderMessages();
  });
  elements.copyFullMarkdownButton.addEventListener('click', () => {
    void copyFullMarkdown();
  });
  elements.copyFilteredMarkdownButton.addEventListener('click', () => {
    void copyFilteredMarkdown();
  });
  elements.lightboxCloseButton.addEventListener('click', closeLightbox);
  elements.lightbox.addEventListener('click', (event) => {
    if (event.target === elements.lightbox) {
      closeLightbox();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.lightboxOpen) {
      closeLightbox();
    }
  });
}

async function initialize() {
  collectElements();
  bindEvents();
  updateSourceMode();
  resetViewerFilters();
  renderGuildOptions();
  renderChannelOptions();
  renderDmOptions();
  await Promise.allSettled([loadDoctor(), loadExports()]);
  await restoreRunningJob();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void initialize();
  }, { once: true });
} else {
  void initialize();
}
