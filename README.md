# discord-crawler

Công cụ CLI **read-only** kết nối Discord Desktop qua Chrome DevTools Protocol (CDP) để crawl lịch sử hội thoại, giữ nguyên ngữ cảnh (ai reply ai, threads, mentions, embeds, forwards), tải ảnh/media về local và xuất ra **Markdown** + **JSON** phục vụ tổng hợp thông tin.

## Tài liệu dự án

- [ARCHITECTURE.md](ARCHITECTURE.md) — Kiến trúc hệ thống, contract TypeScript giữa các module, định dạng export và acceptance criteria.
- [.paseo-slp/workspace-protocol.md](.paseo-slp/workspace-protocol.md) — Quy trình điều phối team SLP (vai trò, scope ownership, fresh-context review gates, stop bound).

## Trạng thái

Đã dựng khung dự án (protocol + architecture contract). Chưa khởi chạy các Peer Engineer triển khai code.
