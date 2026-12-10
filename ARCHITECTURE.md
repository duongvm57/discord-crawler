# Architecture and module contract for `discord-crawler`

This document is the source of truth for the `discord-crawler` architecture, module contracts, and slice acceptance criteria. Coordinator maintains this file. Workers implement against the shared contract and do not change shared interfaces without Coordinator approval.

---

## 1. Mục tiêu sản phẩm (v1)

Xây dựng công cụ CLI **read-only** để crawl và xuất dữ liệu hội thoại từ Discord Desktop (chạy trên Windows, tool chạy được từ WSL2 hoặc trực tiếp trên Windows) phục vụ đọc và tổng hợp thông tin:

- Kết nối tới Discord Desktop đang đăng nhập qua **Chrome DevTools Protocol (CDP)** (cổng mặc định `41829`).
- Bắt `Authorization` và các header `X-*` cần thiết qua CDP `Network` domain (chỉ lưu **trong RAM**), sau đó gọi Discord REST API bằng `window.fetch()` **bên trong ngữ cảnh trang Discord** (`Runtime.evaluate`) để giữ nguyên session/TLS/fingerprint của ứng dụng thật.
- Xuất dữ liệu ra **Markdown** (dễ đọc / đưa vào LLM tổng hợp) và **JSON** (có cấu trúc), giữ đầy đủ ngữ cảnh hội thoại:
  - **Ai reply ai** (`replyTo`: tác giả tin gốc, ID, đoạn trích, đánh dấu nếu tin gốc đã xóa/không khả dụng).
  - **Threads** (crawl thread gắn với channel/message và liên kết rõ ràng).
  - **Resolved mentions** (`<@userId>` → `@displayName`, `<#channelId>` → `#channel-name`).
  - **Embeds & Forwarded messages** (`message_snapshots`).
  - **Tải ảnh / media về local ngay trong lúc crawl** (tránh Discord CDN signed URL hết hạn) và nhúng đường dẫn tương đối trong Markdown.
- **Ngoài phạm vi v1 (cố ý bỏ qua):**
  - Không có thao tác ghi (`send`, `reply`, `react`, `edit`, `delete`).
  - **Bỏ qua `reactions`** (không lưu và không render).

---

## 2. Stack & Thư viện chuẩn

- **Runtime:** Node.js `>=22.18` (ESM, `"type": "module"`, chạy TypeScript trực tiếp bằng native type stripping hoặc build bằng `tsc`, test bằng `node:test`).
- **Production dependencies (tối giản):**
  - `chrome-remote-interface` — kết nối CDP, `Network`, `Runtime` cho Electron.
  - `commander` — định nghĩa CLI commands & flags.
  - `p-limit` — giới hạn concurrency khi tải media.
- **Dev dependencies:**
  - `typescript`, `@types/node`, `@types/chrome-remote-interface`, `devtools-protocol`.
- **Quy ước import TypeScript:** dùng `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, import nội bộ ghi đuôi `.ts` (hoặc `.js` tùy chế độ build — chốt thống nhất ở Slice 0 và tuân theo `tsc --noEmit` + `node --test`).

> **Ghi chú Node 22 native TS:** Node 22 hỗ trợ chạy file `.ts` trực tiếp khi dùng `erasableSyntaxOnly` (không dùng `enum`, `namespace`, parameter properties). Dùng `tsconfig.json` với `noEmit: true`, `allowImportingTsExtensions: true`, `erasableSyntaxOnly: true` để `node src/cli/index.ts` và `node --test` chạy ngay không cần bước build phức tạp.

---

## 3. Cấu trúc thư mục & Quyền sở hữu

```text
discord-crawler/
├── AGENTS.md                   # Quy trình poteto-mode + Paseo
├── ARCHITECTURE.md             # Kiến trúc và contract chung
├── README.md                   # Hướng dẫn cài đặt và tra cứu lệnh
├── package.json                # Slice 0 (Bootstrap)
├── tsconfig.json               # Slice 0 (Bootstrap)
├── src/
│   ├── shared/                 # Slice 0 — contract types & error classes dùng chung
│   │   ├── types.ts
│   │   ├── errors.ts
│   │   └── index.ts
│   ├── core/                   # Slice 1 — CDP, Network sniff, in-page fetch, Discord launcher
│   │   ├── cdp-client.ts
│   │   ├── discord-launcher.ts
│   │   ├── discord-api.ts
│   │   └── index.ts
│   ├── crawl/                  # Slice 2 — crawl engine, pagination, threads, checkpoint
│   │   ├── crawler.ts
│   │   ├── normalizer.ts
│   │   ├── checkpoint.ts
│   │   ├── target.ts
│   │   └── snowflake.ts
│   ├── media/                  # Slice 2 — image/attachment downloader
│   │   └── downloader.ts
│   ├── export/                 # Slice 2 — Markdown & JSON exporters
│   │   ├── markdown.ts
│   │   └── json.ts
│   ├── ui/                     # UI Slices A & B — Local Web UI server + zero-build SPA
│   │   ├── server.ts
│   │   ├── crawl-manager.ts
│   │   ├── exports-store.ts
│   │   ├── types.ts
│   │   ├── index.ts
│   │   └── public/
│   │       ├── index.html
│   │       ├── styles.css
│   │       ├── app.js
│   │       ├── viewer-helpers.js
│   │       └── viewer-helpers.d.ts
│   └── cli/                    # Slice 2 + UI Slice A — CLI entrypoint & commands
│       └── index.ts
└── tests/
    ├── shared/                 # Slice 0
    ├── core/                   # Slice 1
    ├── crawl/                  # Slice 2
    ├── media/                  # Slice 2
    ├── export/                 # Slice 2
    ├── cli/                    # Slice 2 + UI Slice A
    ├── ui/                     # UI Slice A (backend HTTP/SSE/store/manager)
    └── ui-frontend/            # UI Slice B (frontend pure helpers & security checks)
```

*(Tên file chi tiết bên trong `src/core/`, `src/crawl/`, `src/media/`, `src/export/`, `src/cli/` mang tính gợi ý; Engineer toàn quyền tổ chức file nội bộ miễn nằm đúng thư mục được cấp và export đúng public contract.)*

---

## 4. Kiến trúc WSL2 ↔ Windows Discord CDP

```text
[CLI / Crawler (WSL2 hoặc Windows)]
        │
        │  1. HTTP /json/list + WebSocket CDP (port 41829)
        ▼
[Discord Desktop (Electron trên Windows)]
   ├── Network domain ──► bắt Authorization + X-* headers (CHỈ giữ trong RAM)
   └── Runtime.evaluate(window.fetch(...)) ──► https://discord.com/api/v9/...
                                                    │
        ┌───────────────────────────────────────────┘
        ▼
[Batch JSON messages]
   ├──► Media Downloader (fetch + p-limit) ──► <out>/media/<msgId>_<idx>_<name>
   ├──► Normalizer (reply graph, mentions, embeds, forwards; bỏ reactions)
   ├──► Checkpoint (<out>/.checkpoint.json — KHÔNG chứa token)
   └──► Exporter ──► <out>/messages.json + <out>/messages.md (+ threads/)
```

### Quy tắc kết nối & khởi động lại Discord trên Windows
1. **Host resolution order:**
   - Giá trị tường minh `--cdp-host` hoặc env `DISCORD_CDP_HOST`.
   - `127.0.0.1` (hoạt động trên Windows native và WSL2 mirrored networking).
   - Nếu đang chạy trong WSL2 (`/proc/version` chứa `microsoft`/`WSL`) và `127.0.0.1` không kết nối được, thử dò Windows host IP (ví dụ default gateway / `/etc/resolv.conf`).
   - Nếu vẫn không kết nối được, ném `CdpConnectionError` kèm hướng dẫn rõ ràng (bật `--remote-debugging-port=41829`, lưu ý WSL2 NAT vs mirrored networking hoặc chạy trực tiếp trên Windows).
2. **Restart Discord kèm debug flag (`--restart-discord` hoặc lệnh `doctor --restart`):**
   - Tìm bản cài Discord mới nhất trong `%LOCALAPPDATA%\Discord\app-*\Discord.exe` (từ WSL gọi qua `powershell.exe -NoProfile -Command ...`; trên Windows gọi trực tiếp).
   - Đóng tiến trình `Discord.exe` đang chạy, khởi động lại với `--remote-debugging-port=<port>`, chờ cổng CDP mở với timeout rõ ràng.
   - **Chỉ thực hiện restart khi người dùng cho phép tường minh** (flag `--restart-discord` hoặc lệnh chuyên biệt), không tự ý tắt Discord của người dùng khi chưa hỏi/chưa truyền flag.

---

## 5. Contract TypeScript (`src/shared/types.ts` & `src/shared/errors.ts`)

Slice 0 phải cài đặt chính xác các interface cốt lõi dưới đây (được phép bổ sung JSDoc/type helper nhưng không làm vỡ chữ ký):

```ts
// --- Core / CDP Contract ---

export interface CdpOptions {
  host?: string;
  port?: number;               // default: 41829
  authTimeoutMs?: number;      // default: 30_000
  requestTimeoutMs?: number;   // default: 30_000
}

export interface RawApiResponse<T = unknown> {
  status: number;
  headers: Record<string, string>; // lowercase keys
  body: T;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon?: string | null;
}

export interface DiscordChannel {
  id: string;
  guildId?: string;
  name: string;
  type: number;                // Discord channel type enum number
  parentId?: string | null;
  topic?: string | null;
}

export interface DiscordThread extends DiscordChannel {
  parentId: string;
  ownerId?: string;
  messageCount?: number;
  archived?: boolean;
  archiveTimestamp?: string;
}

export interface FetchMessagesParams {
  limit?: number;              // 1..100
  before?: string;
  after?: string;
  around?: string;
}

/**
 * Interface duy nhất mà Slice 2 (cli/crawl/export) sử dụng để giao tiếp với Discord.
 * Cho phép unit test Slice 2 hoàn toàn bằng mock DiscordApiClient không cần Discord thật.
 */
export interface DiscordApiClient {
  listGuilds(): Promise<DiscordGuild[]>;
  listGuildChannels(guildId: string): Promise<DiscordChannel[]>;
  listDmChannels(): Promise<DiscordChannel[]>;
  listActiveGuildThreads(guildId: string): Promise<DiscordThread[]>;
  listArchivedThreads(channelId: string, kind?: 'public' | 'private'): Promise<DiscordThread[]>;
  fetchMessages(channelId: string, params?: FetchMessagesParams): Promise<DiscordRawMessage[]>;
  close(): Promise<void>;
}

// --- Raw Discord Payload (subset cần thiết, bỏ qua reactions) ---

export interface DiscordRawUser {
  id: string;
  username: string;
  global_name?: string | null;
  discriminator?: string;
  bot?: boolean;
}

export interface DiscordRawAttachment {
  id: string;
  filename: string;
  content_type?: string;
  size: number;
  url: string;
  proxy_url?: string;
  width?: number | null;
  height?: number | null;
}

export interface DiscordRawEmbed {
  title?: string;
  description?: string;
  url?: string;
  author?: { name?: string; url?: string };
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  image?: { url?: string; proxy_url?: string; width?: number; height?: number };
  thumbnail?: { url?: string; proxy_url?: string; width?: number; height?: number };
}

export interface DiscordRawMessageReference {
  message_id?: string;
  channel_id?: string;
  guild_id?: string;
  type?: number;               // 0 = default reply, 1 = forward
}

export interface DiscordRawMessageSnapshot {
  message: {
    content: string;
    timestamp: string;
    attachments?: DiscordRawAttachment[];
    embeds?: DiscordRawEmbed[];
  };
}

export interface DiscordRawMessage {
  id: string;
  channel_id: string;
  author: DiscordRawUser;
  content: string;
  timestamp: string;
  edited_timestamp?: string | null;
  type: number;
  mentions?: DiscordRawUser[];
  mention_roles?: string[];
  attachments?: DiscordRawAttachment[];
  embeds?: DiscordRawEmbed[];
  message_reference?: DiscordRawMessageReference;
  referenced_message?: DiscordRawMessage | null;
  message_snapshots?: DiscordRawMessageSnapshot[];
  thread?: {
    id: string;
    name: string;
    type: number;
    parent_id?: string;
    message_count?: number;
  };
  // reactions cố ý KHÔNG định nghĩa & không sử dụng
}

// --- Normalized / Export Contract ---

export interface NormalizedAuthor {
  id: string;
  username: string;
  displayName: string;
  bot: boolean;
}

export interface ReplyRef {
  messageId: string;
  channelId?: string;
  authorId?: string;
  authorName?: string;
  excerpt?: string;
  available: boolean;          // false nếu tin gốc bị xóa hoặc Discord trả referenced_message = null
}

export interface MediaAsset {
  id: string;
  source: 'attachment' | 'embed_image' | 'embed_thumbnail' | 'forward_attachment' | 'forward_embed';
  originalUrl: string;
  filename: string;
  contentType?: string;
  isImage: boolean;
  status: 'downloaded' | 'skipped' | 'failed';
  localPath?: string;          // relative POSIX path, ví dụ: "media/12345_0_screenshot.png"
  bytes?: number;
  error?: string;
}

export interface NormalizedEmbed {
  title?: string;
  description?: string;
  url?: string;
  authorName?: string;
  fields?: Array<{ name: string; value: string }>;
}

export interface ForwardedSnapshot {
  content: string;
  timestamp: string;
  media: MediaAsset[];
  embeds: NormalizedEmbed[];
}

export interface NormalizedMessage {
  id: string;
  channelId: string;
  timestamp: string;
  editedTimestamp?: string | null;
  author: NormalizedAuthor;
  content: string;             // đã resolve mentions (<@id> -> @displayName, <#id> -> #channel)
  rawContent: string;
  replyTo?: ReplyRef;
  threadId?: string;
  threadName?: string;
  media: MediaAsset[];
  embeds: NormalizedEmbed[];
  forwards: ForwardedSnapshot[];
}

export type MediaMode = 'images' | 'all' | 'none';
export type ExportFormat = 'md' | 'json' | 'both';

export interface CrawlOptions {
  guild?: string;              // name hoặc ID
  channel: string;             // name hoặc ID
  outputDir: string;
  format: ExportFormat;        // default: 'both'
  media: MediaMode;            // default: 'images'
  includeThreads: boolean;     // default: true
  limit?: number;
  after?: string;              // ISO date hoặc Snowflake ID
  before?: string;             // ISO date hoặc Snowflake ID
  resume: boolean;             // default: false
  mediaConcurrency: number;    // default: 4
}

export interface CrawlExportBundle {
  exportedAt: string;
  guild?: { id: string; name: string };
  channel: { id: string; name: string; topic?: string | null };
  messageCount: number;
  mediaDownloaded: number;
  mediaFailed: number;
  messages: NormalizedMessage[]; // sắp xếp tăng dần theo thời gian (cũ -> mới) để đọc/tổng hợp
  threads: Array<{
    id: string;
    name: string;
    parentMessageId?: string;
    messageCount: number;
    messages: NormalizedMessage[];
  }>;
}
```

### Error Hierarchy (`src/shared/errors.ts`)
- `DiscordCrawlerError` (base class với `code: string`, `cause?: unknown`)
- `CdpConnectionError` (`CDP_UNREACHABLE`, `CDP_TARGET_NOT_FOUND`, `DISCORD_RESTART_FAILED`)
- `AuthCaptureError` (`AUTH_TIMEOUT`, `AUTH_MISSING`)
- `DiscordApiError` (`API_HTTP_ERROR`, `API_RATE_LIMITED`, `API_FORBIDDEN`)
- `TargetResolutionError` (`GUILD_NOT_FOUND`, `CHANNEL_NOT_FOUND`, `AMBIGUOUS_TARGET`)

> **Redaction invariant:** Mọi error message / serialization trong `src/shared/errors.ts` và `src/core/` phải đảm bảo không bao giờ chứa giá trị `Authorization` hoặc header nhạy cảm.

---

## 6. Bề mặt CLI (v1)

```bash
# Kiểm tra kết nối CDP + trạng thái Discord (tùy chọn --restart để mở lại Discord kèm debug port)
discord-crawler doctor [--cdp-host <host>] [--cdp-port 41829] [--restart]

# Liệt kê guilds (servers)
discord-crawler guilds [--cdp-host <host>] [--cdp-port 41829]

# Liệt kê channels trong 1 guild (theo tên hoặc ID)
discord-crawler channels --guild <name-or-id> [--threads]

# Crawl 1 channel + tải ảnh + xuất Markdown & JSON
discord-crawler crawl \
  --guild <name-or-id> \
  --channel <name-or-id> \
  --out ./output/my-channel \
  [--format both|md|json] \
  [--media images|all|none] \
  [--no-threads] \
  [--limit <n>] \
  [--after <iso-or-snowflake>] \
  [--before <iso-or-snowflake>] \
  [--resume] \
  [--media-concurrency <n>] \
  [--cdp-host <host>] [--cdp-port 41829] [--restart-discord]

# Mở Local Web UI (bảng điều khiển crawl realtime + trình xem hội thoại/ảnh)
discord-crawler ui [--port 41830] [--out-root ./output] [--cdp-host <host>] [--cdp-port 41829] [--no-open]
```

### Định dạng Markdown đầu ra (tối ưu cho đọc & tổng hợp thông tin)
- Đầu file có header metadata (Guild, Channel, thời gian export, số tin nhắn, số ảnh tải thành công/thất bại).
- Tin nhắn sắp xếp **cũ → mới** để đọc xuôi dòng hội thoại.
- Mỗi tin nhắn hiển thị rõ:
  - Header: `### **DisplayName** (@username) · YYYY-MM-DD HH:mm · [#<messageId>]`
  - Nếu là reply: ngay dưới header có blockquote rõ ai rep ai:  
    `> ↩ Replying to **TargetName** ([#<targetId>]): "đoạn trích..."` (hoặc `[tin nhắn gốc đã bị xóa / không khả dụng]` nếu `available: false`).
  - Nội dung đã resolve mentions.
  - Embeds / Forwarded snapshots (nếu có).
  - Ảnh đã tải: `![filename](media/<local_filename>)` (nếu tải lỗi, ghi chú link gốc + lý do lỗi).
  - Nếu tin nhắn mở ra 1 thread đã crawl: chèn link tới file thread `threads/<threadId>_<slug>.md` (hoặc mục thread tương ứng).
- Không render `reactions`.

---

## 7. Kế hoạch chia Slice & Acceptance Criteria

### Slice 0 — Bootstrap & Shared Contract (`feat/bootstrap`)
- **Outcome:** Khởi tạo `package.json`, `tsconfig.json`, cài dependencies (`chrome-remote-interface`, `commander`, `p-limit`, dev types), hiện thực `src/shared/types.ts`, `src/shared/errors.ts` đúng contract mục 5, và 1 unit test smoke cho `src/shared/` + scripts `npm run typecheck`, `npm test`.
- **Acceptance:** `npm run typecheck` và `npm test` pass sạch; `src/shared/errors.ts` có helper redact token và được test.

### Slice 1 — Core CDP & Discord API (`feat/core`)
- **Outcome:**
  - `src/core/cdp-client.ts`: phát hiện host (explicit → `127.0.0.1` → WSL Windows host fallback), attach target Discord qua `chrome-remote-interface`, sniff `Authorization` + `X-*` in-memory qua `Network.requestWillBeSent`, thực thi `fetch()` trong trang qua `Runtime.evaluate`.
  - `src/core/discord-api.ts`: implement `DiscordApiClient` (guilds, channels, DMs, active/archived threads, paginated messages) với xử lý `429 Retry-After` + retry 5xx.
  - `src/core/discord-launcher.ts`: detect trạng thái CDP & helper restart Discord desktop trên Windows (hỗ trợ gọi từ cả WSL lẫn Windows) chỉ khi được yêu cầu tường minh.
  - Unit tests (`tests/core/**`) dùng fake/mock CDP transport & launcher command runner (không cần Discord thật để pass CI local).
- **Acceptance:**
  - Pass toàn bộ unit test & `npm run typecheck`.
  - **Security gate pass:** không có code path nào ghi `Authorization` / `X-*` ra file, console, hay error message; test kiểm chứng redaction pass.

### Slice 2 — Crawl, Media, Export & CLI (`feat/cli-export`)
- **Outcome:**
  - `src/crawl/`: resolve guild/channel theo tên (case-insensitive, báo lỗi rõ nếu trùng tên) hoặc ID; crawl pagination + `--after`/`--before`/`--limit`; crawl threads; checkpoint/resume an toàn không lưu secrets; normalizer giữ reply graph, mentions, embeds, forwards, loại bỏ reactions.
  - `src/media/`: tải ảnh/attachment ngay theo từng batch với `p-limit`, retry 429/5xx, tên file chống trùng + chống path traversal, lỗi 1 file không làm hỏng crawl.
  - `src/export/`: xuất JSON chuẩn `CrawlExportBundle` và Markdown tối ưu cho tổng hợp (cũ → mới, hiển thị rõ ai rep ai, link tương đối tới ảnh và threads).
  - `src/cli/`: các lệnh `doctor`, `guilds`, `channels`, `crawl` nối với `core` và `crawl`/`export`.
  - Unit tests (`tests/crawl/**`, `tests/media/**`, `tests/export/**`, `tests/cli/**`) dùng mock `DiscordApiClient` và mock/local HTTP server cho media downloader.
- **Acceptance:**
  - Pass toàn bộ unit test & `npm run typecheck`.
  - Verified với test fixture có đủ: reply tới tin còn sống, reply tới tin đã xóa, thread con, mention user/channel, attachment ảnh + embed image + URL tải lỗi 404, reactions trong raw input bị loại sạch ở output.

### Integration & Human Acceptance (`main`)
- Lead merge `feat/core` và `feat/cli-export` vào `main`, chạy full `npm run typecheck && npm test` + Integration Review nếu cần.
- Bàn giao Human chạy smoke-test trực tiếp trên Discord Desktop thật (`doctor`, `guilds`, `crawl` 1 channel có reply + ảnh).

---

## 8. Local Web UI Contract (`discord-crawler ui`)

### Mục tiêu và kiến trúc
- Chạy qua lệnh `node src/cli/index.ts ui [--port 41830] [--out-root ./output] [--cdp-host <host>] [--cdp-port <port>] [--no-open]`.
- Zero build step: dùng `node:http` có sẵn của Node 22 phục vụ static SPA (`src/ui/public/index.html`, `styles.css`, `app.js`) và JSON/SSE API.
- Bind cứng `127.0.0.1` (không bind `0.0.0.0`). Mọi `POST` route kiểm tra `Host` và `Origin` (chỉ chấp nhận `127.0.0.1:<port>` hoặc `localhost:<port>` để chống CSRF từ tab trình duyệt khác).
- Auth invariant: `Authorization`, `Cookie`, `X-*` chỉ nằm trong RAM phía Node server, không bao giờ gửi xuống trình duyệt qua JSON/SSE/static file; mọi lỗi trả về đi qua `redactSensitiveText`.

### Chia quyền sở hữu song song
- **Slice UI-A (`feat/ui-backend`)**: `src/crawl/crawler.ts` (thêm optional `onProgress` + `signal` backwards-compatible), `src/ui/*.ts`, `src/cli/index.ts` (thêm subcommand `ui`), `tests/ui/**/*.test.ts`, `tests/crawl/crawler.test.ts`, `tests/cli/cli.test.ts`.
- **Slice UI-B (`feat/ui-frontend`)**: `src/ui/public/**`, `tests/ui-frontend/**/*.test.ts`.

### HTTP & SSE API Contract
- **Static assets**:
  - `GET /` -> `src/ui/public/index.html`
  - `GET /<relative-asset>` -> file trong `src/ui/public/` (chặn path traversal).
- **Doctor & Discord discovery**:
  - `GET /api/doctor` -> `DoctorReport` (không restart).
  - `POST /api/doctor/restart` -> body `{ "confirm": true }` (bắt buộc), trả `DoctorReport`.
  - `GET /api/guilds` -> `{ guilds: DiscordGuild[] }`.
  - `GET /api/guilds/:guildId/channels?threads=1` -> `{ channels: DiscordChannel[], threads: DiscordThread[] }`.
  - `GET /api/dms` -> `{ channels: DiscordChannel[] }`.
- **Crawl jobs & SSE**:
  - `POST /api/crawl` -> body `{ guild?, channel, outputName?, format?, media?, includeThreads?, limit?, after?, before?, resume?, mediaConcurrency? }`, trả `202` `{ job: CrawlJobSummary }` (hoặc `409` nếu đang có job chạy).
  - `GET /api/crawl/jobs` -> `{ jobs: CrawlJobSummary[] }`.
  - `GET /api/crawl/jobs/:jobId` -> `{ job: CrawlJobSummary }`.
  - `POST /api/crawl/jobs/:jobId/cancel` -> hủy job đang chạy bằng `AbortController`, trả `{ job: CrawlJobSummary }`.
  - `GET /api/crawl/jobs/:jobId/events` -> `text/event-stream` phát `event: progress` với payload `CrawlProgressEvent`:
    `{ jobId, status, phase, messageCount, threadCount, currentThreadName?, mediaDownloaded, mediaFailed, exportId?, message, error?, updatedAt }`.
- **Exports viewer & Media**:
  - `GET /api/exports` -> `{ outRoot: string, exports: ExportSummary[] }` (`ExportSummary`: `{ id, exportedAt, guild?, channel, messageCount, threadCount, mediaDownloaded, mediaFailed, hasMarkdown, hasJson, hasCheckpoint }`; hỗ trợ cả export markdown-only `format: "md"` với `hasMarkdown: true, hasJson: false`).
  - `GET /api/exports/:exportId` -> `{ id: string, bundle: CrawlExportBundle, hasMarkdown: boolean, hasJson: boolean }`.
  - `GET /api/exports/:exportId/markdown` -> `text/markdown; charset=utf-8` (`?download=1` gắn `Content-Disposition: attachment`).
  - `GET /api/exports/:exportId/json` -> `application/json; charset=utf-8` (`?download=1` gắn `Content-Disposition: attachment`; trả `404` khi `hasJson === false`).
  - `GET /api/exports/:exportId/media/:filename` -> phục vụ tệp trong `<outRoot>/<exportId>/media/` (chặn path traversal và symlink escape, nhận diện MIME theo extension và magic bytes chuẩn PNG 8 byte / JPEG / GIF87a-GIF89a 6 byte / WEBP cho file không đuôi; thêm `X-Content-Type-Options: nosniff` và `Content-Security-Policy: sandbox` với SVG/file không phải raster image).
