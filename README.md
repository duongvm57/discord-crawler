# discord-crawler

Read-only CLI tool that connects to Windows Discord Desktop over Chrome DevTools Protocol (CDP), crawls message history with full conversation context (replies, threads, resolved mentions, embeds, forwards), downloads images locally during crawl, and exports Markdown and JSON for synthesis.

## Documentation

- [ARCHITECTURE.md](ARCHITECTURE.md) describes the system design, TypeScript contracts, CLI commands, export schema, and slice acceptance criteria.
- [AGENTS.md](AGENTS.md) defines the repository workflow under `poteto-mode`.
