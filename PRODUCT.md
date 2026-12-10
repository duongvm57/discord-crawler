# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Technical builders, researchers, and power users running Discord Desktop on Windows (operating from WSL2 or Windows native) who want to archive, browse, search, and synthesize conversations from community Discord servers and DMs where they do not have admin rights to install a bot.

## Product Purpose

`discord-crawler` is a local, read-only Discord conversation crawler and viewer. It captures full conversation context (who replied to whom, threads, resolved user/channel mentions, embeds, forwarded messages) and downloads images locally during crawl before Discord CDN URLs expire, then exports Markdown and JSON ready for reading or LLM synthesis.

Success on the Web UI means a user can open `http://127.0.0.1:41830`, pick a server and channel in two clicks without typing IDs or hunting for buttons, launch a crawl with sensible defaults, follow live progress, and immediately browse messages, zoom images, or copy clean Markdown for an LLM.

## Positioning

Unlike Discord Bot API tools (which require `Manage Server` permissions and `MESSAGE CONTENT` intent) or external raw-token HTTP scripts (which require extracting encrypted tokens onto disk and mismatch client TLS fingerprints), `discord-crawler` attaches over Chrome DevTools Protocol (CDP) to the user's running Windows Discord Desktop session, keeps auth headers strictly in Node server RAM, and executes read-only `GET` requests through in-page `window.fetch()`.

## Operating Context

- Runs locally via `node src/cli/index.ts ui` on Node.js `>=22.18.0` with zero build step.
- Connects to Windows Discord Desktop on CDP port `41829` (auto-capturing auth even when Discord is idle via passive `blur`/`focus` transitions).
- Reads and writes exports under a local output root (default `./output`), including markdown-only exports (`format: "md"`) and extensionless downloaded images (detected via magic bytes).
- Typical desktop viewports range from `1024px` to `1920px` wide (often half-screen or laptop `1280x800` / `1440x900`).

## Capabilities and Constraints

- Strictly read-only: no write endpoints (`send`, `reply`, `react`, `edit`, `delete`).
- `reactions` are intentionally excluded from storage, JSON, Markdown, and UI.
- Zero build step and zero frontend framework/bundler dependencies: plain HTML, CSS, and browser-native ES modules under `src/ui/public/`.
- Hard security constraints: server binds strictly to `127.0.0.1`, Host/Origin CSRF checks on all `POST` routes, zero tokens ever sent to the browser, zero `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write` with Discord content, safe `http:`/`https:` URL validation only, explicit user confirmation before restarting Discord (`{ confirm: true }`).
- Vietnamese UI copy with standard English technical terms (`CDP`, `Server`, `Channel`, `DM`, `Thread`, `Markdown`, `JSON`, `Media`).

## Evidence on Hand

- Live verified export fixture in `./output/cu-dem-ai-smoke/` (30 real messages, 6 replies, 5 embeds, 7 downloaded images including extensionless PNG/JPEG files from X/Twitter).
- User feedback screenshot showing incumbent UI failure modes: clipped right edge of topbar at laptop width, 6 redundant inputs to select a single channel, 10 exposed crawl fields pushing the primary CTA off-screen, missing loading feedback while channels fetch, and an empty 1/3-width progress column taking space while idle.

## Product Principles

1. **Two clicks to crawl.** Selecting a channel and starting a crawl never requires typing Snowflake IDs, scrolling past advanced inputs, or manually triggering server discovery when CDP is already connected.
2. **Progressive disclosure over form walls.** Keep common choices (scope presets, media mode, threads) as one-click controls; fold rare parameters (manual IDs, custom folder names, exact ISO/Snowflake bounds, concurrency) inside an expandable Advanced section.
3. **Zero wasted real estate.** Idle states stay compact; live progress expands only when a job is active or has just finished.
4. **Honest state feedback.** Every async fetch (doctor, guilds, channels, DMs, export load) shows calm skeleton or inline loading states and explicit recovery actions on error.
5. **Security without friction.** Strict XSS-free DOM construction, localhost-only binding, and opt-in Discord restart confirmation remain invisible during normal reading and crawling.
