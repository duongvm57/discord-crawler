import {
  buildFilteredMarkdown,
  buildIncrementalUpdatePayload,
  buildMediaUrl,
  buildSelectionSummary,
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
} from './viewer-helpers.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_SHAPES = {
  refresh: [
    ['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }],
    ['path', { d: 'M21 3v6h-6' }],
  ],
  search: [
    ['circle', { cx: '11', cy: '11', r: '7' }],
    ['path', { d: 'm20 20-3.8-3.8' }],
  ],
  reply: [
    ['path', { d: 'M9 17 4 12l5-5' }],
    ['path', { d: 'M4 12h9a7 7 0 0 1 7 7v1' }],
  ],
  thread: [
    ['path', { d: 'M6 3v12' }],
    ['path', { d: 'M18 9a3 3 0 0 0-3-3H6' }],
    ['path', { d: 'M18 9v12' }],
    ['path', { d: 'M15 6l3 3-3 3' }],
    ['path', { d: 'M15 18l3 3-3 3' }],
  ],
  image: [
    ['path', { d: 'M4 5h16v14H4z' }],
    ['circle', { cx: '9', cy: '10', r: '1.6' }],
    ['path', { d: 'm5 18 4.5-4.5 3 3L16 13l3 3' }],
  ],
  download: [
    ['path', { d: 'M12 3v12' }],
    ['path', { d: 'm7 10 5 5 5-5' }],
    ['path', { d: 'M5 21h14' }],
  ],
  copy: [
    ['path', { d: 'M9 9h10v12H9z' }],
    ['path', { d: 'M5 15V3h12' }],
  ],
  close: [
    ['path', { d: 'M18 6 6 18' }],
    ['path', { d: 'm6 6 12 12' }],
  ],
  chevron: [
    ['path', { d: 'm9 18 6-6-6-6' }],
  ],
  'chevron-left': [
    ['path', { d: 'm15 18-6-6 6-6' }],
  ],
  'chevron-right': [
    ['path', { d: 'm9 18 6-6-6-6' }],
  ],
  'arrow-right': [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'm13 6 6 6-6 6' }],
  ],
  check: [
    ['path', { d: 'm5 13 4 4L19 7' }],
  ],
  alert: [
    ['path', { d: 'M12 3 2.8 19h18.4z' }],
    ['path', { d: 'M12 9v4' }],
    ['path', { d: 'M12 17h.01' }],
  ],
  plus: [
    ['path', { d: 'M12 5v14' }],
    ['path', { d: 'M5 12h14' }],
  ],
  hash: [
    ['path', { d: 'M10 3 8 21' }],
    ['path', { d: 'M16 3l-2 18' }],
    ['path', { d: 'M4 9h17' }],
    ['path', { d: 'M3 15h17' }],
  ],
  link: [
    ['path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }],
    ['path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }],
  ],
};

const elements = {};
const state = {
  doctor: undefined,
  exports: [],
  exportsRoot: '',
  selectedExportId: undefined,
  selectedExportDetail: undefined,
  bundle: undefined,
  mode: 'crawl',
  sourceType: 'guild',
  guilds: [],
  guildChannels: [],
  guildThreads: [],
  dms: [],
  selectedGuildId: '',
  selectedChannelId: '',
  selectedDmId: '',
  manualChannelBySource: { guild: '', dm: '' },
  guildsLoading: false,
  channelsLoading: false,
  dmsLoading: false,
  guildsLoaded: false,
  dmsLoaded: false,
  guildsError: '',
  channelsError: '',
  dmsError: '',
  channelsRequestSeq: 0,
  scopePreset: '200',
  scopeCustom: false,
  rangeInitialized: false,
  mediaMode: 'images',
  currentJob: undefined,
  currentEventSource: undefined,
  completedExportId: undefined,
  jobActive: false,
  outputNameTouched: false,
  activeThreadId: 'main',
  lightboxOpen: false,
};

const phaseLabels = new Map([
  ['starting', 'Đang khởi tạo job crawl'],
  ['connecting', 'Đang kết nối Discord qua CDP'],
  ['resolve', 'Đang xác định guild/channel'],
  ['resolving', 'Đang xác định guild/channel'],
  ['messages', 'Đang crawl tin nhắn channel'],
  ['crawling_channel', 'Đang crawl tin nhắn channel'],
  ['message_fetch', 'Đang crawl tin nhắn channel'],
  ['threads', 'Đang crawl threads'],
  ['crawling_threads', 'Đang crawl threads'],
  ['media', 'Đang tải media về local'],
  ['downloading_media', 'Đang tải media về local'],
  ['export', 'Đang ghi Markdown/JSON'],
  ['exporting', 'Đang ghi Markdown/JSON'],
  ['done', 'Crawl hoàn tất'],
  ['completed', 'Crawl hoàn tất'],
  ['failed', 'Crawl thất bại'],
  ['cancelled', 'Crawl đã hủy'],
]);

const mediaLabels = new Map([
  ['images', 'Chỉ ảnh'],
  ['all', 'Mọi file'],
  ['none', 'Chỉ text'],
]);

function createSvgIcon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ui-icon');
  for (const [tagName, attributes] of ICON_SHAPES[name] ?? []) {
    const shape = document.createElementNS(SVG_NS, tagName);
    for (const [attribute, value] of Object.entries(attributes)) {
      shape.setAttribute(attribute, value);
    }
    svg.append(shape);
  }
  return svg;
}

function prependIcon(element, name) {
  if (element.querySelector(':scope > svg.ui-icon') !== null) {
    return;
  }
  element.prepend(createSvgIcon(name));
}

function hydrateStaticIcons() {
  for (const element of document.querySelectorAll('[data-icon]')) {
    prependIcon(element, element.dataset.icon);
  }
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
    const serverMessage = typeof data.error?.message === 'string'
      ? data.error.message
      : typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string' ? data.message : `HTTP ${response.status}`;
    throw new Error(serverMessage);
  }
  return data;
}

function jobIdOf(job) {
  return job?.jobId ?? job?.id;
}

function isActiveJobStatus(status) {
  return ['queued', 'running'].includes(String(status ?? '').toLowerCase());
}

function formatCount(value) {
  return new Intl.NumberFormat('vi-VN').format(Number.isFinite(value) ? value : 0);
}

function doctorReady() {
  return state.doctor?.ok === true;
}

function autoLoadDiscovery() {
  if (!doctorReady()) {
    return;
  }
  if (!state.guildsLoaded && !state.guildsLoading) {
    void loadGuilds();
  }
  if (state.sourceType === 'dm' && !state.dmsLoaded && !state.dmsLoading) {
    void loadDms();
  }
}

function updateDoctor(report) {
  state.doctor = report;
  const ready = report?.ok === true;
  elements.doctorDot.classList.remove('status-ok', 'status-error', 'status-unknown');
  elements.doctorDot.classList.add(ready ? 'status-ok' : 'status-error');
  const port = report?.port !== undefined ? String(report.port) : '';
  elements.doctorStatusText.textContent = ready ? `CDP ${port}` : 'CDP chưa sẵn sàng';
  const targetTitle = typeof report?.targetTitle === 'string' && report.targetTitle !== '' ? report.targetTitle : 'Discord';
  const detail = ready
    ? ` · ${targetTitle}`
    : ` · ${report?.message ?? 'Không kết nối được Discord'}`;
  elements.doctorTargetText.textContent = detail;
  const auth = report?.authCaptured === true ? 'auth đã bắt trong RAM' : 'chưa bắt được auth';
  const endpoint = report?.host !== undefined && report?.port !== undefined ? `${report.host}:${report.port}` : 'endpoint không rõ';
  elements.doctorPill.title = `${endpoint} · ${targetTitle} · ${auth}`;
}

async function loadDoctor() {
  elements.doctorDot.classList.remove('status-ok', 'status-error');
  elements.doctorDot.classList.add('status-unknown');
  elements.doctorStatusText.textContent = 'Đang kiểm tra CDP';
  elements.doctorTargetText.textContent = '';
  elements.doctorPill.title = 'Đang kiểm tra CDP';
  try {
    const report = await apiJson('/api/doctor');
    updateDoctor(report);
    if (report?.ok === true) {
      autoLoadDiscovery();
    }
  } catch (error) {
    state.doctor = undefined;
    elements.doctorDot.classList.remove('status-ok', 'status-unknown');
    elements.doctorDot.classList.add('status-error');
    elements.doctorStatusText.textContent = 'CDP chưa sẵn sàng';
    const message = error instanceof Error ? error.message : 'Lỗi không xác định';
    elements.doctorTargetText.textContent = ` · ${message}`;
    elements.doctorPill.title = message;
  }
}

async function restartDoctor() {
  const confirmed = window.confirm('Thao tác này sẽ đóng Discord Desktop hiện tại và khởi động lại với CDP debug port. Bạn có chắc muốn tiếp tục?');
  if (!confirmed) {
    return;
  }
  elements.doctorRestartButton.disabled = true;
  elements.doctorStatusText.textContent = 'Đang restart Discord';
  elements.doctorTargetText.textContent = '';
  try {
    const report = await apiJson('/api/doctor/restart', {
      method: 'POST',
      body: { confirm: true },
    });
    updateDoctor(report);
    if (report?.ok === true) {
      autoLoadDiscovery();
    }
  } catch (error) {
    elements.doctorStatusText.textContent = 'Restart thất bại';
    elements.doctorTargetText.textContent = ` · ${error instanceof Error ? error.message : 'Lỗi không xác định'}`;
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

function renderSkeletonRows(container, count = 6) {
  clearElement(container);
  for (let index = 0; index < count; index += 1) {
    container.append(createElement('div', 'skeleton-row'));
  }
}

function renderPickerMessage(container, text, isError = false) {
  clearElement(container);
  container.append(createElement('div', isError ? 'picker-error' : 'picker-empty', text));
}

function createPickerRow({ id, label, meta, active, iconName, onSelect }) {
  const button = createElement('button', `picker-row${active ? ' active' : ''}`);
  button.type = 'button';
  button.setAttribute('role', 'option');
  button.setAttribute('aria-selected', active ? 'true' : 'false');
  button.title = label;
  button.dataset.targetId = id;
  if (iconName !== undefined) {
    button.append(createSvgIcon(iconName));
  }
  button.append(createElement('span', 'picker-row-label', label));
  if (meta !== undefined && meta !== '') {
    button.append(createElement('span', 'picker-row-meta', meta));
  }
  button.addEventListener('click', onSelect);
  return button;
}

function filteredGuilds() {
  const query = elements.guildFilterInput.value.trim().toLocaleLowerCase();
  if (query === '') {
    return state.guilds;
  }
  return state.guilds.filter((guild) => `${guild.name} ${guild.id}`.toLocaleLowerCase().includes(query));
}

function selectedGuild() {
  return state.guilds.find((guild) => guild.id === state.selectedGuildId);
}

function selectableChannels() {
  return filterSelectableChannels(state.guildChannels, state.guildThreads, elements.channelFilterInput.value);
}

function selectedChannel() {
  return filterSelectableChannels(state.guildChannels, state.guildThreads, '').find((channel) => channel.id === state.selectedChannelId);
}

function filteredDms() {
  const query = elements.dmFilterInput.value.trim().toLocaleLowerCase();
  if (query === '') {
    return state.dms;
  }
  return state.dms.filter((channel) => `${channel.name} ${channel.id}`.toLocaleLowerCase().includes(query));
}

function selectedDm() {
  return state.dms.find((channel) => channel.id === state.selectedDmId);
}

function renderGuildList() {
  if (state.guildsLoading) {
    renderSkeletonRows(elements.guildList);
    return;
  }
  if (state.guildsError !== '') {
    renderPickerMessage(elements.guildList, `${state.guildsError} Bấm Làm mới để thử lại.`, true);
    return;
  }
  const guilds = filteredGuilds();
  if (guilds.length === 0) {
    const text = state.guildsLoaded
      ? 'Không có server khớp bộ lọc.'
      : 'Đang chờ CDP sẵn sàng để tải server.';
    renderPickerMessage(elements.guildList, text);
    return;
  }
  clearElement(elements.guildList);
  const fragment = document.createDocumentFragment();
  for (const guild of guilds) {
    fragment.append(createPickerRow({
      id: guild.id,
      label: guild.name,
      active: guild.id === state.selectedGuildId,
      onSelect: () => selectGuild(guild),
    }));
  }
  elements.guildList.append(fragment);
}

function renderChannelList() {
  if (state.channelsLoading) {
    renderSkeletonRows(elements.channelList);
    return;
  }
  if (state.channelsError !== '') {
    renderPickerMessage(elements.channelList, `${state.channelsError} Chọn lại server hoặc bấm Làm mới.`, true);
    return;
  }
  if (state.selectedGuildId === '' && elements.guildManualInput.value.trim() === '') {
    renderPickerMessage(elements.channelList, 'Chọn một server để tải channels.');
    return;
  }
  const channels = selectableChannels();
  if (channels.length === 0) {
    renderPickerMessage(elements.channelList, 'Không có channel/thread khớp bộ lọc.');
    return;
  }
  clearElement(elements.channelList);
  const fragment = document.createDocumentFragment();
  for (const channel of channels) {
    fragment.append(createPickerRow({
      id: channel.id,
      label: `#${channel.name}`,
      meta: channel.kind === 'thread' ? 'thread' : undefined,
      active: channel.id === state.selectedChannelId,
      iconName: channel.kind === 'thread' ? 'thread' : undefined,
      onSelect: () => selectChannel(channel),
    }));
  }
  elements.channelList.append(fragment);
}

function renderDmList() {
  if (state.dmsLoading) {
    renderSkeletonRows(elements.dmList);
    return;
  }
  if (state.dmsError !== '') {
    renderPickerMessage(elements.dmList, `${state.dmsError} Bấm Làm mới để thử lại.`, true);
    return;
  }
  const dms = filteredDms();
  if (dms.length === 0) {
    const text = state.dmsLoaded
      ? 'Không có DM khớp bộ lọc.'
      : 'Đang chờ CDP sẵn sàng để tải DM.';
    renderPickerMessage(elements.dmList, text);
    return;
  }
  clearElement(elements.dmList);
  const fragment = document.createDocumentFragment();
  for (const channel of dms) {
    fragment.append(createPickerRow({
      id: channel.id,
      label: channel.name,
      active: channel.id === state.selectedDmId,
      onSelect: () => selectDm(channel),
    }));
  }
  elements.dmList.append(fragment);
}

function renderPickers() {
  renderGuildList();
  renderChannelList();
  renderDmList();
}

async function loadGuilds() {
  state.guildsLoading = true;
  state.guildsError = '';
  renderGuildList();
  try {
    const data = await apiJson('/api/guilds');
    state.guilds = Array.isArray(data.guilds) ? data.guilds : [];
    state.guildsLoaded = true;
    setMessage(elements.crawlFormMessage, `Đã tải ${formatCount(state.guilds.length)} servers.`, 'success');
  } catch (error) {
    state.guildsError = error instanceof Error ? error.message : 'Không tải được servers.';
  } finally {
    state.guildsLoading = false;
    renderGuildList();
    updateSelectionSummary();
  }
}

async function loadChannelsForGuild(guildId, sequence) {
  state.channelsLoading = true;
  state.channelsError = '';
  state.guildChannels = [];
  state.guildThreads = [];
  renderChannelList();
  try {
    const data = await apiJson(`/api/guilds/${encodePath(guildId)}/channels`);
    if (sequence !== state.channelsRequestSeq) {
      return;
    }
    state.guildChannels = Array.isArray(data.channels) ? data.channels : [];
    state.guildThreads = Array.isArray(data.threads) ? data.threads : [];
    setMessage(elements.crawlFormMessage, `Đã tải ${formatCount(state.guildChannels.length)} channels.`, 'success');
  } catch (error) {
    if (sequence !== state.channelsRequestSeq) {
      return;
    }
    state.channelsError = error instanceof Error ? error.message : 'Không tải được channels.';
  } finally {
    if (sequence === state.channelsRequestSeq) {
      state.channelsLoading = false;
      renderChannelList();
      updateSelectionSummary();
    }
  }
}

async function loadDms() {
  state.dmsLoading = true;
  state.dmsError = '';
  renderDmList();
  try {
    const data = await apiJson('/api/dms');
    state.dms = Array.isArray(data.channels) ? data.channels : [];
    state.dmsLoaded = true;
    setMessage(elements.crawlFormMessage, `Đã tải ${formatCount(state.dms.length)} DM channels.`, 'success');
  } catch (error) {
    state.dmsError = error instanceof Error ? error.message : 'Không tải được DMs.';
  } finally {
    state.dmsLoading = false;
    renderDmList();
    updateSelectionSummary();
  }
}

function isRangeScopeMode() {
  return state.scopePreset === 'range' && !state.scopeCustom;
}

function currentChannelSelection() {
  const manualChannel = elements.channelManualInput.value.trim();
  const isDm = state.sourceType === 'dm';
  const target = isDm ? selectedDm() : selectedChannel();
  const manualLooksNamed = manualChannel !== '' && !/^\d{15,25}$/u.test(manualChannel);
  return {
    manualChannel,
    isDm,
    channelName: manualLooksNamed ? manualChannel : target?.name ?? '',
    channelId: manualChannel !== '' && !manualLooksNamed ? manualChannel : target?.id ?? '',
  };
}

function refreshOutputNameSuggestion() {
  if (state.outputNameTouched) {
    return;
  }
  const channelName = currentChannelSelection().channelName.trim();
  if (channelName === '') {
    return;
  }
  const base = suggestOutputName(channelName);
  const suffix = isRangeScopeMode()
    ? formatRangeSuffix(elements.rangeFromInput.value, elements.rangeToInput.value)
    : '';
  const maxBaseLength = suffix === '' ? 60 : Math.max(1, 80 - suffix.length - 1);
  const trimmedBase = base.slice(0, maxBaseLength).replace(/-+$/u, '');
  const suggestion = suffix === '' ? base : `${trimmedBase}-${suffix}`;
  elements.outputNameInput.value = suggestion;
  elements.outputNameInput.placeholder = suggestion;
}

function displayDateInputValue(value) {
  const parts = String(value).split('-');
  if (parts.length !== 3) {
    return value;
  }
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function rangeScopeLabel() {
  const from = elements.rangeFromInput.value;
  const to = elements.rangeToInput.value;
  if (from !== '' && to !== '') {
    return `${displayDateInputValue(from)} → ${displayDateInputValue(to)}`;
  }
  if (from !== '') {
    return `${displayDateInputValue(from)} → hiện tại`;
  }
  if (to !== '') {
    return `Đến ${displayDateInputValue(to)}`;
  }
  return 'Từ – Đến';
}

function currentRangeValidationError() {
  if (!isRangeScopeMode()) {
    return '';
  }
  const bounds = resolveDateRangeBounds(elements.rangeFromInput.value, elements.rangeToInput.value);
  return bounds.invalid === true ? bounds.error : '';
}

function updateRangePanel() {
  const visible = isRangeScopeMode();
  elements.dateRangePanel.classList.toggle('hidden', !visible);
  const error = currentRangeValidationError();
  elements.dateRangeError.textContent = error;
  elements.dateRangeError.classList.toggle('hidden', error === '');
  for (const input of [elements.rangeFromInput, elements.rangeToInput]) {
    input.setAttribute('aria-invalid', error === '' ? 'false' : 'true');
  }
}

function syncRangeAdvancedInputs() {
  const bounds = resolveDateRangeBounds(elements.rangeFromInput.value, elements.rangeToInput.value);
  elements.limitInput.value = '';
  elements.afterInput.value = bounds.invalid === true ? '' : bounds.after ?? '';
  elements.beforeInput.value = bounds.invalid === true ? '' : bounds.before ?? '';
  elements.afterDateInput.value = '';
  elements.beforeDateInput.value = '';
}

function applyRangeInputValues(from, to) {
  elements.rangeFromInput.value = from;
  elements.rangeToInput.value = to;
  syncRangeAdvancedInputs();
  refreshOutputNameSuggestion();
  updateSelectionSummary();
}

function handleRangeInputChange() {
  applyRangeInputValues(elements.rangeFromInput.value, elements.rangeToInput.value);
}

function initializeRangeInputs() {
  if (state.rangeInitialized) {
    return;
  }
  state.rangeInitialized = true;
  if (elements.rangeFromInput.value !== '' || elements.rangeToInput.value !== '') {
    return;
  }
  const now = new Date();
  const currentMonth = monthDateRange(now.getFullYear(), now.getMonth() + 1);
  const previousMonth = currentMonth === undefined
    ? undefined
    : shiftDateRangeByMonth(currentMonth.from, currentMonth.to, -1);
  if (previousMonth !== undefined) {
    elements.rangeFromInput.value = previousMonth.from;
    elements.rangeToInput.value = previousMonth.to;
  }
}

function localDateInputValue(date) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function applyMonthRange(delta) {
  const now = new Date();
  const currentMonth = monthDateRange(now.getFullYear(), now.getMonth() + 1);
  if (currentMonth === undefined) {
    return;
  }
  const target = delta === 0 ? currentMonth : shiftDateRangeByMonth(currentMonth.from, currentMonth.to, delta);
  if (target !== undefined) {
    applyRangeInputValues(target.from, target.to);
  }
}

function shiftVisibleRange(delta) {
  let target = shiftDateRangeByMonth(elements.rangeFromInput.value, elements.rangeToInput.value, delta);
  if (target === undefined) {
    const now = new Date();
    const currentMonth = monthDateRange(now.getFullYear(), now.getMonth() + 1);
    target = currentMonth === undefined ? undefined : shiftDateRangeByMonth(currentMonth.from, currentMonth.to, delta);
  }
  if (target !== undefined) {
    applyRangeInputValues(target.from, target.to);
  }
}

function applyLast90Days() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 90);
  applyRangeInputValues(localDateInputValue(from), localDateInputValue(to));
}

function updateSelectionSummary() {
  const manualGuild = elements.guildManualInput.value.trim();
  const guild = selectedGuild();
  const selection = currentChannelSelection();
  const preset = resolveCrawlPreset(state.scopePreset);
  const scopeLabel = isRangeScopeMode()
    ? rangeScopeLabel()
    : state.scopeCustom ? 'Tùy chỉnh' : preset?.label ?? 'Tùy chỉnh';
  const summary = buildSelectionSummary({
    sourceType: state.sourceType,
    guildName: manualGuild !== '' && manualGuild !== guild?.id ? manualGuild : guild?.name,
    channelName: selection.channelName,
    channelId: selection.channelId,
    scopeLabel,
    mediaLabel: mediaLabels.get(state.mediaMode) ?? 'Chỉ ảnh',
    includeThreads: elements.includeThreadsInput.checked,
    resume: elements.resumeInput.checked,
  });
  elements.selectionSummary.textContent = summary;
  const ready = selection.manualChannel !== '' || selection.channelId !== '';
  const rangeError = currentRangeValidationError();
  updateRangePanel();
  elements.selectionSummary.classList.toggle('ready', ready);
  elements.startCrawlButton.disabled = !ready || state.jobActive || rangeError !== '';
  elements.guildManualInput.disabled = selection.isDm;
  updateIncrementalButtonState();
}

function selectGuild(guild) {
  state.selectedGuildId = guild.id;
  state.selectedChannelId = '';
  elements.guildManualInput.value = guild.id;
  elements.channelManualInput.value = '';
  renderGuildList();
  updateSelectionSummary();
  const sequence = state.channelsRequestSeq + 1;
  state.channelsRequestSeq = sequence;
  void loadChannelsForGuild(guild.id, sequence);
}

function selectChannel(channel) {
  state.selectedChannelId = channel.id;
  elements.channelManualInput.value = channel.id;
  refreshOutputNameSuggestion();
  renderChannelList();
  updateSelectionSummary();
}

function selectDm(channel) {
  state.selectedDmId = channel.id;
  elements.channelManualInput.value = channel.id;
  refreshOutputNameSuggestion();
  renderDmList();
  updateSelectionSummary();
}

function syncManualGuild() {
  const value = elements.guildManualInput.value.trim();
  const match = state.guilds.find((guild) => guild.id === value || guild.name.toLocaleLowerCase() === value.toLocaleLowerCase());
  if (match !== undefined && match.id !== state.selectedGuildId) {
    selectGuild(match);
    return;
  }
  if (value === '') {
    state.selectedGuildId = '';
    state.selectedChannelId = '';
    state.channelsRequestSeq += 1;
    state.guildChannels = [];
    state.guildThreads = [];
    state.channelsError = '';
    renderGuildList();
    renderChannelList();
  }
  updateSelectionSummary();
}

function syncManualChannel() {
  const value = elements.channelManualInput.value.trim();
  if (state.sourceType === 'dm') {
    const match = state.dms.find((channel) => channel.id === value || channel.name.toLocaleLowerCase() === value.toLocaleLowerCase());
    state.selectedDmId = match?.id ?? '';
    if (match !== undefined) {
      renderDmList();
    }
  } else {
    const match = filterSelectableChannels(state.guildChannels, state.guildThreads, '').find((channel) => channel.id === value || channel.name.toLocaleLowerCase() === value.toLocaleLowerCase());
    state.selectedChannelId = match?.id ?? '';
    if (match !== undefined) {
      renderChannelList();
    }
  }
  if (value !== '' && !/^\d{15,25}$/u.test(value)) {
    refreshOutputNameSuggestion();
  }
  updateSelectionSummary();
}

function setSourceType(sourceType) {
  state.manualChannelBySource[state.sourceType] = elements.channelManualInput.value;
  state.sourceType = sourceType;
  elements.channelManualInput.value = state.manualChannelBySource[sourceType] ?? '';
  const isGuild = sourceType === 'guild';
  elements.guildSourceButton.classList.toggle('active', isGuild);
  elements.dmSourceButton.classList.toggle('active', !isGuild);
  elements.guildSourceButton.setAttribute('aria-pressed', isGuild ? 'true' : 'false');
  elements.dmSourceButton.setAttribute('aria-pressed', isGuild ? 'false' : 'true');
  elements.guildPicker.classList.toggle('hidden', !isGuild);
  elements.dmPicker.classList.toggle('hidden', isGuild);
  if (!isGuild && doctorReady() && !state.dmsLoaded && !state.dmsLoading) {
    void loadDms();
  }
  updateSelectionSummary();
}

function refreshCurrentSource() {
  if (state.sourceType === 'dm') {
    void loadDms();
    return;
  }
  void loadGuilds();
  const guildId = elements.guildManualInput.value.trim() || state.selectedGuildId;
  if (guildId !== '') {
    const sequence = state.channelsRequestSeq + 1;
    state.channelsRequestSeq = sequence;
    void loadChannelsForGuild(guildId, sequence);
  }
}

function setActiveButtonInGroup(group, predicate) {
  for (const button of group.querySelectorAll('button')) {
    button.classList.toggle('active', predicate(button));
  }
}

function applyScopePreset(presetId) {
  if (presetId === 'range') {
    state.scopePreset = 'range';
    state.scopeCustom = false;
    initializeRangeInputs();
    syncRangeAdvancedInputs();
    setActiveButtonInGroup(elements.scopePresetGroup, (button) => button.dataset.preset === 'range');
    refreshOutputNameSuggestion();
    updateSelectionSummary();
    return;
  }
  const preset = resolveCrawlPreset(presetId);
  if (preset === undefined) {
    return;
  }
  state.scopePreset = preset.id;
  state.scopeCustom = false;
  elements.limitInput.value = preset.values.limit !== undefined ? String(preset.values.limit) : '';
  elements.afterInput.value = preset.values.after ?? '';
  elements.beforeInput.value = '';
  elements.afterDateInput.value = '';
  elements.beforeDateInput.value = '';
  setActiveButtonInGroup(elements.scopePresetGroup, (button) => button.dataset.preset === preset.id);
  refreshOutputNameSuggestion();
  updateSelectionSummary();
}

function markScopeCustom() {
  state.scopeCustom = true;
  setActiveButtonInGroup(elements.scopePresetGroup, () => false);
  refreshOutputNameSuggestion();
  updateSelectionSummary();
}

function setMediaMode(mediaMode) {
  state.mediaMode = mediaMode;
  setActiveButtonInGroup(elements.mediaModeGroup, (button) => button.dataset.media === mediaMode);
  updateSelectionSummary();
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
    markScopeCustom();
  }
}

function buildCrawlPayload() {
  const channel = elements.channelManualInput.value.trim() || (state.sourceType === 'dm' ? state.selectedDmId : state.selectedChannelId);
  if (channel === '') {
    throw new Error(state.sourceType === 'dm' ? 'Vui lòng chọn hoặc nhập DM cần crawl.' : 'Vui lòng chọn hoặc nhập channel cần crawl.');
  }
  const payload = {
    channel,
    format: elements.formatSelect.value,
    media: state.mediaMode,
    includeThreads: elements.includeThreadsInput.checked,
    resume: elements.resumeInput.checked,
    mediaConcurrency: integerOrUndefined(elements.mediaConcurrencyInput.value) ?? 4,
  };
  if (state.sourceType === 'guild') {
    const guild = elements.guildManualInput.value.trim() || state.selectedGuildId;
    if (guild !== '') {
      payload.guild = guild;
    }
  }
  const outputName = elements.outputNameInput.value.trim();
  if (outputName !== '') {
    payload.outputName = outputName;
  }
  if (isRangeScopeMode()) {
    const bounds = resolveDateRangeBounds(elements.rangeFromInput.value, elements.rangeToInput.value);
    if (bounds.invalid === true) {
      throw new Error(bounds.error);
    }
    if (bounds.after !== undefined) {
      payload.after = bounds.after;
    }
    if (bounds.before !== undefined) {
      payload.before = bounds.before;
    }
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
  if (normalized === 'queued') {
    return 'queued';
  }
  return 'running';
}

function showProgressBanner() {
  elements.progressBanner.classList.remove('hidden');
}

function applyProgress(progress) {
  const status = String(progress.status ?? 'running');
  const normalizedStatus = terminalStatusClass(status);
  const active = isActiveJobStatus(status);
  state.jobActive = active;
  showProgressBanner();
  elements.jobStatusBadge.textContent = status;
  elements.jobStatusBadge.className = `job-badge ${normalizedStatus}`;
  elements.jobSubtitle.textContent = progress.jobId !== undefined ? `Job ${progress.jobId}` : 'Job crawl đang chạy';
  elements.phaseText.textContent = phaseLabel(progress.phase);
  elements.statMessages.textContent = formatCount(progress.messageCount ?? 0);
  elements.statThreads.textContent = formatCount(progress.threadCount ?? 0);
  elements.statMediaDownloaded.textContent = formatCount(progress.mediaDownloaded ?? 0);
  elements.statMediaFailed.textContent = formatCount(progress.mediaFailed ?? 0);
  elements.currentThreadText.textContent = progress.currentThreadName !== undefined ? `Thread: ${progress.currentThreadName}` : '';
  elements.jobMessage.textContent = progress.error ?? progress.message ?? 'Đang nhận tiến độ realtime…';
  elements.jobMessage.title = elements.jobMessage.textContent;
  elements.progressBar.classList.toggle('indeterminate', active);
  elements.progressBar.style.width = active ? '' : status.toLowerCase() === 'completed' ? '100%' : '12%';
  elements.cancelCrawlButton.disabled = !active;
  elements.dismissProgressButton.classList.toggle('hidden', active);
  elements.openCompletedExportButton.classList.toggle('hidden', status.toLowerCase() !== 'completed' || progress.exportId === undefined);
  if (!active) {
    closeEventSource();
  }
  if (status.toLowerCase() === 'completed') {
    state.completedExportId = progress.exportId;
    void loadExports();
  }
  updateSelectionSummary();
}

function connectJobEvents(jobId) {
  closeEventSource();
  showProgressBanner();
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
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Cấu hình crawl chưa hợp lệ.', 'error');
    return;
  }
  state.jobActive = true;
  updateSelectionSummary();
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
    state.jobActive = false;
    setMessage(elements.crawlFormMessage, error instanceof Error ? error.message : 'Không khởi tạo được crawl.', 'error');
  } finally {
    updateSelectionSummary();
  }
}

async function cancelCurrentJob() {
  const jobId = jobIdOf(state.currentJob) ?? state.currentJob?.jobId;
  if (jobId === undefined || jobId === '') {
    return;
  }
  elements.cancelCrawlButton.disabled = true;
  try {
    const data = await apiJson(`/api/crawl/jobs/${encodePath(jobId)}/cancel`, { method: 'POST', body: {} });
    state.currentJob = data.job;
    elements.jobMessage.textContent = 'Đã gửi yêu cầu hủy crawl.';
  } catch (error) {
    elements.jobMessage.textContent = error instanceof Error ? error.message : 'Không hủy được job.';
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
      state.jobActive = true;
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
        applyProgress(latest);
      }
    }
  } catch {
    elements.jobMessage.textContent = 'Không khôi phục được trạng thái job khi tải trang.';
  }
}

function renderExportsList() {
  clearElement(elements.exportsList);
  elements.exportsRootText.textContent = state.exportsRoot === '' ? 'Không rõ thư mục output' : state.exportsRoot;
  elements.exportsRootText.title = elements.exportsRootText.textContent;
  if (state.exports.length === 0) {
    elements.exportsList.append(createElement('div', 'empty-export muted-text', 'Chưa có bản export nào.'));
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
      fileBox.append(createSvgIcon('download'), link);
      fileBox.append(createElement('span', 'media-kind', `Đã tải local${asset.bytes !== undefined ? ` · ${formatBytes(asset.bytes)}` : ''}`));
      grid.append(fileBox);
      continue;
    }
    if (asset.status === 'failed') {
      const errorBox = createElement('div', 'media-error');
      errorBox.append(createSvgIcon('alert'), createElement('strong', '', `Media lỗi: ${asset.filename ?? 'không rõ tên'}`));
      errorBox.append(createElement('span', 'media-kind', asset.error ?? 'Không rõ lỗi'));
      appendOriginalMediaLink(errorBox, asset.originalUrl);
      grid.append(errorBox);
      continue;
    }
    const skippedBox = createElement('div', 'media-file');
    skippedBox.append(createSvgIcon('image'), createElement('strong', '', asset.filename ?? 'Media chưa tải'));
    skippedBox.append(createElement('span', 'media-kind', 'Không được tải theo cấu hình crawl'));
    appendOriginalMediaLink(skippedBox, asset.originalUrl);
    grid.append(skippedBox);
  }
  container.append(grid);
}

function appendEmbed(container, embed) {
  const card = createElement('div', 'embed-card');
  const label = createElement('div', 'embed-label');
  label.append(createSvgIcon('link'), document.createTextNode('Embed'));
  card.append(label);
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
  const label = createElement('div', 'forward-label');
  label.append(createSvgIcon('reply'), document.createTextNode('Forwarded snapshot'));
  card.append(label);
  card.append(createElement('div', 'forward-time', formatTimestamp(forward.timestamp)));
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
    const unavailable = createElement('div', 'reply-card unavailable');
    unavailable.append(createSvgIcon('alert'));
    unavailable.append(createElement('span', '', `Tin nhắn gốc đã bị xóa / không khả dụng · [#${replyTo.messageId}]`));
    container.append(unavailable);
    return;
  }
  const button = createElement('button', 'reply-card');
  button.type = 'button';
  button.append(createSvgIcon('reply'));
  button.append(document.createTextNode('Trả lời '));
  button.append(createElement('strong', '', `@${replyTo.authorName ?? 'unknown'}`));
  button.append(createElement('span', 'reply-excerpt', `: "${replyTo.excerpt ?? ''}"`));
  button.addEventListener('click', () => scrollToMessage(replyTo.messageId));
  container.append(button);
}

function renderMessage(message, exportId, bundle) {
  const article = createElement('article', 'message-row');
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
      const button = createElement('button', 'thread-open-button');
      button.type = 'button';
      button.append(createSvgIcon('thread'), document.createTextNode(`Mở thread: ${thread.name} (${formatCount(count)} tin)`));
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
    const empty = createElement('div', 'empty-state');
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

function updateIncrementalButtonState() {
  const canUpdate = state.selectedExportId !== undefined
    && state.bundle?.channel?.id !== undefined
    && !state.jobActive;
  elements.updateExportButton.disabled = !canUpdate;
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
  updateIncrementalButtonState();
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

async function updateCurrentExport() {
  const exportId = state.selectedExportId;
  if (exportId === undefined || state.bundle === undefined) {
    return;
  }
  const payload = buildIncrementalUpdatePayload(exportId, state.bundle);
  if (payload === undefined) {
    setMessage(elements.viewerActionMessage, 'Không xác định được channel hoặc mốc tin nhắn để cập nhật.', 'error');
    return;
  }
  state.jobActive = true;
  elements.updateExportButton.disabled = true;
  updateSelectionSummary();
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
    setMessage(elements.viewerActionMessage, 'Đang cập nhật export bằng crawl job mới.', 'success');
    setMessage(elements.crawlFormMessage, `Đang cập nhật export ${exportId}.`, 'success');
    setMode('crawl');
    connectJobEvents(jobId);
  } catch (error) {
    state.jobActive = false;
    setMessage(elements.viewerActionMessage, error instanceof Error ? error.message : 'Không khởi tạo được cập nhật.', 'error');
  } finally {
    updateSelectionSummary();
    updateIncrementalButtonState();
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
    setMessage(elements.viewerActionMessage, error instanceof Error ? error.message : 'Không copy được Markdown.', 'error');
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
    setMessage(elements.viewerActionMessage, error instanceof Error ? error.message : 'Không copy được Markdown.', 'error');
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
  elements.refreshSourcesButton.addEventListener('click', refreshCurrentSource);
  elements.guildFilterInput.addEventListener('input', renderGuildList);
  elements.channelFilterInput.addEventListener('input', renderChannelList);
  elements.dmFilterInput.addEventListener('input', renderDmList);
  elements.guildManualInput.addEventListener('input', syncManualGuild);
  elements.channelManualInput.addEventListener('input', syncManualChannel);
  elements.outputNameInput.addEventListener('input', () => {
    state.outputNameTouched = elements.outputNameInput.value.trim() !== '';
  });
  for (const input of [elements.rangeFromInput, elements.rangeToInput]) {
    input.addEventListener('input', handleRangeInputChange);
    input.addEventListener('change', handleRangeInputChange);
  }
  elements.rangeThisMonthButton.addEventListener('click', () => applyMonthRange(0));
  elements.rangePreviousMonthButton.addEventListener('click', () => applyMonthRange(-1));
  elements.rangeShiftBackwardButton.addEventListener('click', () => shiftVisibleRange(-1));
  elements.rangeShiftForwardButton.addEventListener('click', () => shiftVisibleRange(1));
  elements.rangeLast90Button.addEventListener('click', applyLast90Days);
  elements.afterDateInput.addEventListener('change', () => syncDatetimeInput(elements.afterDateInput, elements.afterInput));
  elements.beforeDateInput.addEventListener('change', () => syncDatetimeInput(elements.beforeDateInput, elements.beforeInput));
  for (const input of [elements.limitInput, elements.afterInput, elements.beforeInput]) {
    input.addEventListener('input', markScopeCustom);
  }
  for (const button of elements.scopePresetGroup.querySelectorAll('button[data-preset]')) {
    button.addEventListener('click', () => applyScopePreset(button.dataset.preset));
  }
  for (const button of elements.mediaModeGroup.querySelectorAll('button[data-media]')) {
    button.addEventListener('click', () => setMediaMode(button.dataset.media));
  }
  elements.includeThreadsInput.addEventListener('change', updateSelectionSummary);
  elements.resumeInput.addEventListener('change', updateSelectionSummary);
  elements.guildSourceButton.addEventListener('click', () => setSourceType('guild'));
  elements.dmSourceButton.addEventListener('click', () => setSourceType('dm'));
  elements.crawlForm.addEventListener('submit', (event) => {
    void startCrawl(event);
  });
  elements.cancelCrawlButton.addEventListener('click', () => {
    void cancelCurrentJob();
  });
  elements.dismissProgressButton.addEventListener('click', () => {
    elements.progressBanner.classList.add('hidden');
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
  elements.updateExportButton.addEventListener('click', () => {
    void updateCurrentExport();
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
  hydrateStaticIcons();
  bindEvents();
  resetViewerFilters();
  setSourceType('guild');
  renderPickers();
  applyScopePreset('200');
  setMediaMode('images');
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
