# discord-crawler

Công cụ CLI kèm Local Web UI chỉ đọc (read-only) kết nối tới ứng dụng Discord Desktop trên Windows qua Chrome DevTools Protocol (CDP), thu thập lịch sử hội thoại cùng đầy đủ ngữ cảnh, tải ảnh về máy ngay trong quá trình crawl, xem lại trực tiếp trên trình duyệt và xuất ra Markdown cùng JSON để đọc hoặc đưa vào LLM tổng hợp.

Phiên bản v1 giữ nguyên quan hệ reply ("ai reply ai"), threads, mentions đã resolve (`<@id>` thành `@displayName`, `<#id>` thành `#channel`), embeds và forwarded messages (`message_snapshots`). Công cụ cố ý bỏ qua `reactions` và không có bất kỳ thao tác ghi nào (`send`, `reply`, `react`, `edit`, `delete`).

## Tại sao dùng CDP thay vì Discord Bot API

Discord cung cấp Bot API chính thức, nhưng Bot API không giải quyết được nhu cầu đọc và tổng hợp hội thoại cá nhân trong các server cộng đồng.

| Tiêu chí | Discord Bot API | Script HTTP gọi REST bằng raw user token | `discord-crawler` (CDP + in-page `window.fetch`) |
| --- | --- | --- | --- |
| Quyền cần có | Cần quyền `Manage Server` để mời bot vào server | Không cần quyền admin | Không cần quyền admin |
| Đọc server cộng đồng (chỉ là thành viên) | Không đọc được nếu admin không cài bot | Có | Có |
| Đọc kênh DM cá nhân | Không đọc được DM của người dùng | Có | Có |
| Lưu trữ token trên ổ đĩa | Lưu bot token trong `.env` | Thường phải copy/lưu user token hoặc tự giải mã `safeStorage` | Không lưu token ra đĩa, chỉ giữ trong RAM suốt phiên chạy |
| TLS fingerprint và header `X-*` | Chuẩn Bot API | Dễ lệch TLS/JA3 và `X-Super-Properties` so với client thật | Đi qua chính Electron renderer của Discord Desktop đang chạy |

1. **Giới hạn của Discord Bot API.** Bot chỉ đọc được tin nhắn ở những server mà admin đồng ý cài bot và ứng dụng bot được bật `MESSAGE CONTENT` intent. Khi bạn chỉ là thành viên bình thường trong một server cộng đồng hoặc muốn xuất lịch sử DM cá nhân, Bot API không dùng được.
2. **Hạn chế khi gọi REST bằng raw user token từ bên ngoài.** Trên Discord Desktop Windows, token lưu trên đĩa được mã hóa qua Electron `safeStorage`. Việc tự trích xuất token để lưu ra file cấu hình làm tăng rủi ro rò rỉ, đồng thời gọi API từ HTTP client bên ngoài có TLS fingerprint và bộ header `X-*` khác ứng dụng thật.
3. **Lý do chọn CDP kèm `window.fetch()` trong trang Discord.** Công cụ gắn vào phiên Discord Desktop người dùng đã đăng nhập sẵn, bắt `Authorization` và các header `X-*` trong RAM qua `Network.requestWillBeSent`, rồi gọi `GET /api/v9/...` trực tiếp bằng `window.fetch()` bên trong Electron renderer. Cách này đọc được đúng những gì tài khoản của bạn nhìn thấy trên giao diện, không ghi token ra ổ đĩa và giữ nguyên hành vi mạng của ứng dụng thật.

Lưu ý: công cụ thiết kế thuần chỉ đọc (read-only) và tuân thủ `429 Retry-After` cho nhu cầu sao lưu, tổng hợp cá nhân. Người dùng tự chịu trách nhiệm cân nhắc Điều khoản Dịch vụ của Discord khi dùng trên tài khoản của mình.

## Cơ chế hoạt động

```text
[CLI hoặc Local Web UI (127.0.0.1:41830) trên WSL2 hoặc Windows]
        |
        | 1. CDP HTTP /json/list + WebSocket (mặc định cổng 41829)
        v
[Discord Desktop (Electron trên Windows)]
   ├── Network.requestWillBeSent -> bắt Authorization + X-* headers (chỉ giữ trong RAM)
   └── Runtime.evaluate(window.fetch) -> gọi GET /api/v9/... trong ngữ cảnh trang Discord
                                                |
        +---------------------------------------+
        v
[Xử lý từng batch 100 tin nhắn]
   ├── Media Downloader (p-limit) -> <out>/media/<msgId>_<idx>_<sanitizedName>
   ├── Normalizer -> reply graph, resolved mentions, embeds, forwards (loại reactions)
   ├── Checkpoint -> <out>/.checkpoint.json (atomic write, không chứa token)
   └── Exporter -> <out>/messages.md, <out>/messages.json, <out>/threads/*.md
```

- **Giữ nguyên session thật.** Mọi request REST chạy bằng `window.fetch()` bên trong chính trang Discord đang đăng nhập, giữ nguyên TLS fingerprint và session của ứng dụng Desktop.
- **Tự bắt auth ngay cả khi Discord đứng yên.** Nếu chưa thấy request nào sau khi bật CDP `Network`, client gửi tín hiệu `blur`/`focus`/`visibilitychange` theo chu kỳ nhẹ để Discord tự đẩy request nền mà không reload trang hay ngắt cuộc gọi thoại.
- **Tải ảnh theo từng batch.** Ảnh và tệp đính kèm được tải xuống ngay sau mỗi batch phân trang thay vì đợi kết thúc crawl, tránh lỗi hết hạn Discord CDN signed URL.
- **Chỉ khởi động lại Discord khi được yêu cầu.** Công cụ không tự đóng ứng dụng Discord đang chạy trừ khi người dùng truyền cờ `--restart` hoặc `--restart-discord`.

## Yêu cầu môi trường

- **Node.js `>=22.18.0`.** Dự án chạy TypeScript trực tiếp bằng native type stripping của Node 22 (`erasableSyntaxOnly: true`), không cần bước build.
- **Discord Desktop trên Windows.** Ứng dụng cài ở vị trí chuẩn `%LOCALAPPDATA%\Discord\app-*\Discord.exe` và đã đăng nhập sẵn.
- **Hệ điều hành chạy CLI.** Chạy trực tiếp trên Windows hoặc từ WSL2 (tự dò host theo thứ tự `--cdp-host` / `DISCORD_CDP_HOST`, `127.0.0.1`, rồi fallback IP Windows host từ bảng định tuyến hoặc `/etc/resolv.conf`).

## Cài đặt

```bash
git clone https://github.com/duongvm57/discord-crawler.git
cd discord-crawler
npm install
```

Chạy trực tiếp bằng `node src/cli/index.ts <command>`. Nếu muốn dùng lệnh ngắn `discord-crawler` ở mọi thư mục, chạy một lần:

```bash
npm link
```

## Bắt đầu nhanh

1. Khởi động lại Discord Desktop kèm cổng debug `41829` và kiểm tra khả năng bắt auth:

   ```bash
   node src/cli/index.ts doctor --restart
   ```

   Nếu Discord đã mở sẵn với cổng `41829`, bỏ cờ `--restart`:

   ```bash
   node src/cli/index.ts doctor
   ```

2. Liệt kê các server (guilds) và kênh (channels):

   ```bash
   node src/cli/index.ts guilds
   node src/cli/index.ts channels --guild "Tên Server" --threads
   ```

3. Crawl một channel kèm tải ảnh và xuất cả Markdown lẫn JSON:

   ```bash
   node src/cli/index.ts crawl \
     --guild "Tên Server" \
     --channel "general" \
     --out ./output/general
   ```

4. Hoặc mở **Local Web UI** trên trình duyệt để chọn server/channel bằng giao diện, xem tiến độ crawl realtime, đọc hội thoại, phóng to ảnh và copy nhanh cho LLM:

   ```bash
   node src/cli/index.ts ui
   ```

   Server lắng nghe tại `http://127.0.0.1:41830` và tự mở trình duyệt mặc định (truyền `--no-open` nếu chỉ muốn in URL).

### Một số tình huống thường dùng

Crawl nhanh 50 tin gần nhất (không quét threads):

```bash
node src/cli/index.ts crawl \
  --guild "Tên Server" \
  --channel "general" \
  --limit 50 \
  --no-threads \
  --out ./output/smoke
```

Lọc theo khoảng thời gian (chấp nhận ISO 8601 hoặc Discord Snowflake ID):

```bash
node src/cli/index.ts crawl \
  --guild "Tên Server" \
  --channel "general" \
  --after 2026-01-01T00:00:00Z \
  --before 2026-02-01T00:00:00Z \
  --out ./output/jan-2026
```

Chạy tiếp từ checkpoint để lấy tin mới (kể cả reply mới trong active threads) hoặc backfill phần còn thiếu mà không trùng tin:

```bash
node src/cli/index.ts crawl \
  --guild "Tên Server" \
  --channel "general" \
  --out ./output/general \
  --resume
```

Tải toàn bộ tệp đính kèm (`all`) hoặc chỉ lấy nội dung văn bản (`none`):

```bash
node src/cli/index.ts crawl --guild "Tên Server" --channel "general" --media all --out ./output/all-files
node src/cli/index.ts crawl --guild "Tên Server" --channel "general" --media none --out ./output/text-only
```

Crawl kênh DM (bỏ `--guild`, truyền DM channel ID hoặc tên):

```bash
node src/cli/index.ts crawl --channel "<dm-channel-id-hoặc-tên>" --out ./output/dm
```

## Tra cứu lệnh CLI

### `doctor`

Kiểm tra kết nối CDP, khả năng tìm thấy trang Discord và trạng thái bắt `Authorization` trong RAM.

| Flag | Mặc định | Mô tả |
| --- | --- | --- |
| `--cdp-host <host>` | Tự dò | Host CDP tường minh (ghi đè `DISCORD_CDP_HOST`). |
| `--cdp-port <port>` | `41829` | Cổng CDP của Discord Desktop. |
| `--restart` | `false` | Đóng Discord hiện tại và mở lại kèm `--remote-debugging-port`. |
| `--json` | `false` | In báo cáo kiểm tra dạng JSON. |

### `guilds`

Liệt kê toàn bộ server (tên và ID) mà tài khoản đang đăng nhập có quyền truy cập.

| Flag | Mặc định | Mô tả |
| --- | --- | --- |
| `--cdp-host <host>` | Tự dò | Host CDP tường minh. |
| `--cdp-port <port>` | `41829` | Cổng CDP. |
| `--restart-discord` | `false` | Khởi động lại Discord kèm cổng debug trước khi chạy. |
| `--json` | `false` | In danh sách dạng JSON. |

### `channels`

Liệt kê danh sách channel (và tùy chọn threads) trong một guild.

| Flag | Mặc định | Mô tả |
| --- | --- | --- |
| `--guild <name-or-id>` | Bắt buộc | Tên guild (không phân biệt hoa thường) hoặc Snowflake ID. |
| `--threads` | `false` | Bao gồm active threads và archived threads. |
| `--cdp-host <host>` | Tự dò | Host CDP tường minh. |
| `--cdp-port <port>` | `41829` | Cổng CDP. |
| `--restart-discord` | `false` | Khởi động lại Discord kèm cổng debug trước khi chạy. |
| `--json` | `false` | In danh sách dạng JSON. |

### `crawl`

Crawl tin nhắn, tải media theo từng batch, lưu checkpoint và xuất Markdown/JSON.

| Flag | Mặc định | Mô tả |
| --- | --- | --- |
| `--guild <name-or-id>` | Tùy chọn | Tên hoặc ID của guild. Bỏ qua khi crawl DM hoặc dùng channel ID trực tiếp. |
| `--channel <name-or-id>` | Bắt buộc | Tên channel (hỗ trợ tiền tố `#`) hoặc Snowflake ID. |
| `--out <dir>` | Bắt buộc | Thư mục lưu file xuất, media và checkpoint. |
| `--format <format>` | `both` | Định dạng xuất: `both`, `md` hoặc `json`. |
| `--media <mode>` | `images` | Chế độ tải tệp: `images` (chỉ ảnh), `all` (mọi tệp) hoặc `none`. |
| `--no-threads` | `false` | Bỏ qua việc crawl threads gắn với channel. |
| `--limit <n>` | Không giới hạn | Số tin nhắn tối đa cho channel chính và cho mỗi thread. |
| `--after <iso-or-snowflake>` | Không | Chỉ lấy tin sau mốc ISO 8601 hoặc Snowflake ID. |
| `--before <iso-or-snowflake>` | Không | Chỉ lấy tin trước mốc ISO 8601 hoặc Snowflake ID. |
| `--resume` | `false` | Tiếp tục từ `.checkpoint.json` trong thư mục `--out`. |
| `--media-concurrency <n>` | `4` | Số luồng tải media song song (`p-limit`). |
| `--cdp-host <host>` | Tự dò | Host CDP tường minh. |
| `--cdp-port <port>` | `41829` | Cổng CDP. |
| `--restart-discord` | `false` | Khởi động lại Discord kèm cổng debug trước khi crawl. |

### `ui`

Khởi chạy Local Web UI (bind cứng `127.0.0.1`) gồm bảng điều khiển crawl realtime (SSE) và trình xem hội thoại/ảnh/threads cho các bản đã xuất.

| Flag | Mặc định | Mô tả |
| --- | --- | --- |
| `--port <port>` | `41830` | Cổng HTTP của Web UI trên `127.0.0.1`. |
| `--out-root <dir>` | `./output` | Thư mục gốc chứa các bản export để đọc và lưu mới. |
| `--cdp-host <host>` | Tự dò | Host CDP tường minh. |
| `--cdp-port <port>` | `41829` | Cổng CDP của Discord Desktop. |
| `--no-open` | `false` | Không tự mở trình duyệt khi khởi động server. |

Tính năng chính trên Web UI:
- Kiểm tra trạng thái CDP live và nút khởi động lại Discord có hộp thoại xác nhận (`POST /api/doctor/restart` kèm `{ confirm: true }`).
- Chọn Guild/DM và tìm nhanh channel bằng visual picker 2 cột, đặt phạm vi 1-click (`50 tin`, `200 tin`, `7 ngày`, `30 ngày`, `Từ – Đến` kèm điền nhanh tháng/90 ngày và mũi tên lùi/tiến từng tháng, `Toàn bộ`), tự đặt tên thư mục theo khoảng ngày để không ghi đè, xem tiến độ crawl realtime qua SSE và hủy job an toàn (vẫn giữ checkpoint).
- Duyệt các thư mục trong `--out-root`, tìm kiếm từ khóa, lọc theo tác giả/ảnh/reply, chuyển luồng channel/thread, click reply để nhảy tới tin gốc, xem ảnh inline + lightbox (kể cả ảnh không đuôi nhờ nhận diện magic bytes), nút `Cập nhật tin mới` chạy `--resume` hai chiều chỉ kéo phần thiếu/mới, và copy Markdown toàn bộ hoặc phần đang lọc để dán vào LLM.

## Cấu trúc dữ liệu xuất ra

```text
<out>/
├── messages.md                   # Hội thoại sắp xếp cũ -> mới, tối ưu cho đọc và tổng hợp
├── messages.json                 # CrawlExportBundle chuẩn cấu trúc
├── .checkpoint.json              # Trạng thái phục vụ --resume (không lưu secrets)
├── media/
│   └── <msgId>_<idx>_<name>      # Ảnh/tệp đã tải local, chống path traversal
└── threads/
    └── <threadId>_<slug>.md      # File Markdown riêng cho từng thread đã crawl
```

Ví dụ một đoạn tin nhắn trong `messages.md`:

```markdown
### **Alice** (@alice) · 2026-12-09 14:10 · [#1580225180217905222]

Báo cáo tuần này ở ảnh dưới.

![report.png](media/1580225180217905222_0_report.png)

### **Bob** (@bob) · 2026-12-09 14:12 · [#1580225564554436671]
> ↩ Replying to **Alice** ([#1580225180217905222]): "Báo cáo tuần này ở ảnh dưới."

Đã xem, phần chi phí rõ rồi.
```

## Xử lý rate limit

### Discord REST API (`src/core/discord-api.ts`)

- **Phân trang tuần tự.** Các yêu cầu lấy tin nhắn (tối đa `100` tin mỗi batch) và lấy threads chạy tuần tự theo từng trang, không mở nhiều kết nối song song lên cùng một endpoint REST.
- **HTTP `429 Too Many Requests`.** Client đọc `retry_after` trong JSON body (quy đổi giây sang ms) hoặc header `Retry-After` (mặc định `500ms` nếu thiếu), chờ đúng khoảng thời gian Discord yêu cầu rồi thử lại tối đa `3` lần. Nếu vẫn vượt giới hạn, client dừng lại và ném `DiscordApiError` (`API_RATE_LIMITED`) thay vì tiếp tục gửi request.
- **HTTP `500-599`.** Client thử lại tối đa `3` lần với exponential backoff bắt đầu từ `500ms`, trần `5000ms`.
- **HTTP `401` / `403`.** Dừng ngay không retry. Riêng `403` khi liệt kê archived threads của guild được bỏ qua an toàn để không làm hỏng phiên crawl.
- **Bảo toàn tiến độ.** Checkpoint `.checkpoint.json` được ghi atomic sau mỗi batch và mỗi thread. Nếu phiên crawl dừng vì `API_RATE_LIMITED`, bạn có thể chờ một lúc rồi chạy lại cùng lệnh kèm `--resume` để tiếp tục từ điểm dừng.

### Media CDN (`src/media/downloader.ts`)

- **Giới hạn luồng song song.** Bộ tải media giới hạn concurrency qua `p-limit`, mặc định `4` tệp cùng lúc (chỉnh được bằng `--media-concurrency <n>`).
- **Timeout và retry.** Mỗi lần tải có timeout `30000ms` (`AbortController`). Khi gặp `429` (đọc header `Retry-After`), `5xx` hoặc timeout, downloader thử lại tối đa `2` lần với backoff từ `100ms`. Các lỗi `404` không retry; tệp lỗi được ghi nhận `status: "failed"` và không làm gián đoạn các tệp khác.

### Khuyến nghị khi crawl channel lớn

- Giới hạn phạm vi bằng `--after`, `--before` hoặc `--limit` thay vì quét toàn bộ lịch sử nhiều năm trong một lần.
- Thêm `--no-threads` khi không cần nội dung trong threads để giảm đáng kể số request trên các channel đông người.
- Dùng `--resume` cho những lần cập nhật sau để chỉ lấy tin mới và tái sử dụng tệp ảnh đã tải sẵn trong `<out>/media/`.
- Giảm `--media-concurrency` xuống `2` nếu tải nhiều tệp trên đường truyền yếu hoặc gặp `429` từ CDN.

## Nguyên tắc bảo mật

- Header `Authorization`, `Cookie` và mọi `X-*` chỉ nằm trong private in-memory fields của CDP client và bị xóa khỏi bộ nhớ khi gọi `close()`.
- Công cụ không ghi credentials ra ổ đĩa, `stdout`, `stderr`, `DoctorReport`, `.checkpoint.json`, `messages.json` hay `messages.md`.
- Mọi thông báo lỗi, stack trace và `cause` lồng nhau đều đi qua bộ lọc `redactSensitiveText` trong `src/shared/errors.ts` (xử lý inline headers, JSON lồng nhiều lớp, chuỗi bị cắt ngang và token Discord).
- `executeApi` chặn cứng mọi HTTP method khác `GET`.
- Web UI chỉ bind `127.0.0.1`, kiểm tra `Host` và `Origin` trên mọi `POST` route để chống CSRF/DNS rebinding, gắn `X-Content-Type-Options: nosniff` và `Content-Security-Policy: sandbox` cho SVG/file không phải ảnh raster, chặn path traversal và symlink thoát ra ngoài `outRoot`, đồng thời frontend chỉ dựng DOM qua `textContent` (không dùng `innerHTML`).

## Cấu trúc mã nguồn và kiểm thử

```text
src/
├── shared/
│   ├── types.ts                  # Contract types dùng chung giữa Core, Crawl và CLI
│   ├── errors.ts                 # Error hierarchy và bộ redact tuyến tính
│   └── index.ts
├── core/
│   ├── cdp-client.ts             # Host resolution, CDP attach, auth capture, in-page fetch
│   ├── discord-api.ts            # Implement DiscordApiClient, retry 429/5xx, pagination
│   ├── discord-launcher.ts       # Dò Discord.exe trên Windows/WSL2, opt-in restart, doctor
│   └── index.ts
├── crawl/
│   ├── crawler.ts                # Engine phân trang, time window, threads, batch media
│   ├── normalizer.ts             # Reply graph, mention resolution, embeds, forwards
│   ├── checkpoint.ts             # Đọc/ghi atomic .checkpoint.json, chặn key nhạy cảm
│   ├── target.ts                 # Resolve guild, channel, DM theo tên hoặc ID
│   └── snowflake.ts              # Chuyển đổi ISO 8601 <-> Discord Snowflake (BigInt)
├── media/
│   └── downloader.ts             # Tải media song song, retry 429/5xx, timeout per-attempt
├── export/
│   ├── markdown.ts               # Xuất Markdown an toàn (escape metadata, link tương đối)
│   └── json.ts                   # Xuất JSON CrawlExportBundle
├── ui/
│   ├── server.ts                 # HTTP/SSE server loopback 127.0.0.1 kèm CSRF/Origin guard
│   ├── crawl-manager.ts          # Quản lý crawl job realtime, cancel và cleanup lifecycle
│   ├── exports-store.ts          # Đọc exports, chặn traversal/symlink, sniff magic bytes
│   ├── types.ts                  # Contract types cho UI API và SSE
│   ├── index.ts                  # Entrypoint startUiServer
│   └── public/                   # SPA không cần build (index.html, styles.css, app.js, viewer-helpers.js)
└── cli/
    └── index.ts                  # CLI commands (doctor, guilds, channels, crawl, ui)
```

Chạy kiểm tra kiểu và toàn bộ `210` unit tests (chạy hoàn toàn offline, không cần Discord thật):

```bash
npm run typecheck
npm test
```

## Tài liệu liên quan

- [ARCHITECTURE.md](ARCHITECTURE.md) trình bày thiết kế hệ thống, contract TypeScript, đặc tả CLI và tiêu chí chia slice.
- [PRODUCT.md](PRODUCT.md) và [DESIGN.md](DESIGN.md) mô tả ngữ cảnh sản phẩm và hệ thống thiết kế cho Local Web UI (theo chuẩn `impeccable`).
- [AGENTS.md](AGENTS.md) mô tả quy trình phát triển và điều phối agent theo `poteto-mode`.
