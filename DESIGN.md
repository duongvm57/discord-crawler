# Design System (`discord-crawler` Local Web UI)

Surface mode: **Operate** (Crawl workspace & job controls) + **Read** (Conversation viewer & LLM export reader).

## Visual Direction

Calm, high-precision **Dark-Slate Archival Utility**. The interface recedes behind the user's Discord servers, channels, and conversation content. Restraint shows through flat layered surfaces, crisp hairline separation, consistent inline SVG iconography, and a single committed Cobalt accent reserved strictly for primary actions, active selection, and focus states.

## Palette & Elevation Tokens

Use cool slate neutrals with clearly stepped luminance (contrast >= 4.5:1 for all body/placeholder text, >= 3:1 for large text and controls):

- `--bg-canvas`: `#0f1117` (main workspace ground)
- `--bg-rail`: `#141720` (left sidebar and top bar shell)
- `--bg-surface`: `#191d28` (picker panes, composer/action bar, message media containers)
- `--bg-surface-hover`: `#202534` (hover state for interactive rows and secondary buttons)
- `--bg-surface-active`: `#242b3d` (selected list row / segmented active pill)
- `--border-subtle`: `#262b38` (hairline 1px borders; declare elevation ONCE via border, never ghost-card border + wide shadow)
- `--border-strong`: `#363e52` (focused inputs, hover borders)
- `--text-primary`: `#eef1f6`
- `--text-secondary`: `#a2acc0` (cool-tinted secondary text, never muddy neutral gray)
- `--text-muted`: `#7c869c`
- `--accent`: `#5b6ef5` (primary CTA, active tab indicator, selected ring)
- `--accent-hover`: `#6e80ff`
- `--accent-tint`: `rgba(91, 110, 245, 0.14)` (selected row background, mention badge tint)
- Semantic states (always paired with text label and icon, never color alone):
  - `--ok`: `#34d399`, `--ok-tint`: `rgba(52, 211, 153, 0.12)`
  - `--warn`: `#fbbf24`, `--warn-tint`: `rgba(251, 191, 36, 0.12)`
  - `--danger`: `#f87171`, `--danger-tint`: `rgba(248, 113, 113, 0.12)`

### Hard Bans (from Impeccable Craft Floor)
- No nested cards inside cards. Use flat surface shifts, hairline dividers, and generous spacing instead.
- No one-sided accent bars (`border-left: 3px solid ...`) on rounded boxes (for replies, embeds, or forwards use a full hairline border + subtle tinted surface + leading inline SVG icon/label).
- No Unicode glyphs (`↻`, `↩`, `×`, `✓`) or decorative emoji standing in for UI icons. Author crisp inline SVGs (`16px`, `stroke-width: 1.75`, `stroke-linecap: round`, `stroke-linejoin: round`) via a shared DOM helper. (Real Discord channel names and message text render verbatim via `textContent`.)
- No kicker/eyebrow labels stacked above headings.
- Theme browser surfaces: `::selection`, `caret-color`, `:focus-visible` outline (`2px solid var(--accent)`, `outline-offset: 2px`), custom subtle scrollbars, and `font-variant-numeric: tabular-nums` on every counter, metric, and timestamp.

## Typography

- **UI & Reading Sans**: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (fixed rem scale, never fluid `clamp()`).
- **Monospace** (strictly for Snowflake IDs, file paths, and code snippets): `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`.
- **Fixed Scale**:
  - Page heading: `1.25rem` (20px), weight `600`, tracking `-0.02em`
  - Section heading: `0.9375rem` (15px), weight `600`
  - Body / message prose: `0.9375rem` (15px), line-height `1.55`, measure `65-74ch` in Conversation Viewer
  - Controls / list rows: `0.875rem` (14px), weight `500`
  - Metadata / timestamps / pills: `0.75rem` (12px), `tabular-nums`

## Layout & Responsive Geometry

### 1. Top Bar (`height: 52px`, zero horizontal overflow at `>= 1024px`)
- Single clean horizontal flex bar with `min-width: 0` discipline so nothing clips:
  - Left: compact brand mark (`discord-crawler`) + read-only indicator.
  - Center/flexible (`min-width: 0; flex: 1`): compact live CDP status pill (green/red dot + `CDP 41829` + truncated channel title with `text-overflow: ellipsis` + `title` attribute).
  - Right (`flex-shrink: 0`): segmented workspace switcher (`Crawl` | `Lịch sử`) + compact action buttons (`Kiểm tra`, `Restart Discord`).
- Below `960px`, topbar wraps cleanly onto 2 neat rows without clipping or horizontal scrollbar.

### 2. Left Rail (`width: 260px` on desktop, collapses cleanly below `960px`)
- Primary quick-action button `+ Crawl mới` at top.
- Header `Đã crawl` with refresh SVG icon button and truncated output folder path.
- Flat scrollable list of exported folders (channel name, guild/DM subtitle, tabular stats `30 tin · 7 ảnh`, compact date). Active export highlighted with `--accent-tint` and full hairline accent border.

### 3. Crawl Workspace (Operate Mode — 2-Click Flow Fitting Above the Fold at `1280x800`)
Single centered column (`max-width: 960px`, generous breathing room, zero wasted right-hand empty progress column):
1. **Header + Source Switch**: title `Crawl hội thoại`, segmented source toggle (`Server` | `DM`), and small refresh button (`Làm mới`).
2. **2-Pane Interactive Picker** (`height: 260px` desktop, stacks vertically on mobile):
   - **Left pane (Server)**: inline search input (`Tìm server...`) + clickable rows with active state. Auto-loads on page boot when `doctor.ok === true`; displays calm shimmer skeleton rows while loading.
   - **Right pane (Channel)**: inline search input (`Tìm channel...`) + clickable rows (`#name`, optional `thread` badge). Category items (`type === 4`) are omitted from selectable rows (or rendered as non-interactive group labels) so users never misclick a category. Clicking any server immediately shows skeleton rows in the right pane and loads channels (race-safe request token).
   - **DM mode**: single full-width searchable list of DM channels (auto-loads on first visit when CDP is ready).
3. **Quick Scope & Media Bar** (one clean row of segmented pill buttons, zero text inputs):
   - Phạm vi: `50 tin` | `200 tin` (default) | `7 ngày` | `30 ngày` | `Toàn bộ`
   - Media: `Chỉ ảnh` (default) | `Mọi file` | `Chỉ text`
   - Inline toggles: `Bao gồm threads` (checked by default) and `Chạy tiếp (--resume)`
4. **Primary Action Footer** (always visible above the fold at `1280x800`):
   - Left: live summary of current selection (`Cú Đêm AI / #ai-lười-chat-tổng-🫂 · 200 tin · Chỉ ảnh · Có threads`, or calm prompt when no channel is selected).
   - Right: ONE prominent primary CTA button **`Bắt đầu crawl`** (disabled until a channel or manual channel input is set, or while a job is running).
5. **Expandable Live Progress Banner** (`hidden` when idle!):
   - Appears smoothly right below the action bar only when a job is `queued`, `running`, `completed`, `failed`, or `cancelled`.
   - Compact progress bar + tabular inline stats (`Tin nhắn`, `Threads`, `Media`, `Lỗi`) + phase message + contextual action (`Hủy crawl` while running; **`Mở xem kết quả`** when completed; `Ẩn` when terminal).
6. **Progressive Disclosure `<details>` — `Tùy chọn nâng cao`** (closed by default):
   - Contains manual `Guild ID / tên` & `Channel ID / tên` (2-way synced with picker), `Tên thư mục lưu`, `Định dạng xuất` (`both` / `md` / `json`), custom `--limit`, `After` / `Before` (date picker + ISO/Snowflake), and `Media concurrency`.

### 4. Conversation Viewer (Read Mode)
- Sticky compact header: `#channel`, guild/DM badge, tabular counts, and clean action row (`Copy Markdown`, `Copy phần lọc`, `Tải .md`, `Tải .json`).
- Compact filter toolbar: keyword search, author select, `Có ảnh` / `Có reply` pill toggles, and thread tab strip when threads exist.
- Flat chronological message stream (`max-width: 74ch` prose measure, hairline dividers between messages, zero nested cards):
  - Reply reference as a compact clickable pill with inline SVG reply icon; clicking scrolls smoothly to and flashes the target message if visible.
  - Inline lazy image thumbnails opening a native `<dialog>` / full-screen Lightbox (`Esc`, backdrop click, close SVG button).
  - Embeds and forwarded snapshots styled with subtle tinted fill + full hairline border (no one-sided border).
  - Zero `reactions` rendered anywhere.

## Motion

- `150ms–200ms` transitions (`cubic-bezier(0.22, 1, 0.36, 1)`) strictly for state changes (hover, selected pill, progress bar width, jump-to-reply highlight pulse). No page-load entrance choreography. Respect `prefers-reduced-motion: reduce`.
