---
name: create-verification-skill
description: "Tạo một project-local verification skill giúp điều khiển và kiểm chứng ứng dụng đúng như người dùng thật (bất kỳ ngôn ngữ, framework hay nền tảng nào). Dùng cho /create-verification-skill hoặc khi dự án chưa có quy trình script hóa để chứng minh hành vi UI/CLI/service."
disable-model-invocation: true
---

# Create a verification skill

Mọi dự án nghiêm túc đều cần cách script hóa để chạy ứng dụng thật và chứng minh hành vi: khởi chạy, thao tác tính năng như người dùng thật, và thu bằng chứng. Skill này sinh ra một project-local skill tại `.agents/skills/verify-<app>/` dành riêng cho repo để agent đọc lạnh ở phiên sau có thể tự dùng ngay.

## 1. Khảo sát repo trước, không hỏi vặt người dùng

Trả lời các mục sau trực tiếp từ codebase, chỉ hỏi người dùng điều không thể quan sát:

- **Surface:** người dùng thực tế tương tác với gì (web UI, CLI/TUI, desktop app, API, library)? Chọn bề mặt chính và ghi chú phần còn lại.
- **Run:** ứng dụng khởi chạy local thế nào (package scripts, README, port, env vars, seed data, auth)?
- **Drive:** điều khiển tự động bằng gì? Ưu tiên harness có sẵn (Playwright, PTY, script test, debug port), sau đó mới chọn công thức chung (Paseo browser/CDP cho web/Electron, shell/PTY cho CLI/TUI, HTTP cho service).
- **Observe:** thu bằng chứng gì (screenshot, terminal output, response body, log, file xuất ra, exit code, DB state)?
- **Isolate:** có chạy song song 2 instance được không (port, thư mục dữ liệu, profile)? Nếu không, ghi rõ trong skill để tránh đụng phiên của người dùng.

Nếu checkout hiện tại chưa build/chạy được, sửa hoặc báo rõ trước khi viết skill.

## 2. Tạo skill trong `.agents/skills/verify-<app>/SKILL.md`

Viết `SKILL.md` có YAML frontmatter (`name: verify-<app>` và `description`) cùng các mục bám sát thực tế repo (không để placeholder):

- **Launch:** lệnh khởi chạy chính xác và dấu hiệu thực sự sẵn sàng (không chỉ mở port), kèm teardown. Với CLI chạy ngắn, launch là bước chuẩn bị/cài đặt một lần rồi mỗi lượt chạy trong thư mục output/temp cô lập riêng.
- **Doctor:** một kiểm tra read-only trả lời "instance này có sẵn sàng để drive không?" (process sống, đúng build, port đúng, auth hợp lệ).
- **Drive:** công thức thao tác dùng đúng lệnh, cờ CLI hoặc selector thật của repo.
- **Evidence:** cần thu gì và lưu ở đâu. Đi đúng luồng người dùng thật, chụp cả hành động lẫn trạng thái kết quả và side effects (file ghi ra, exit code); chỉ mock tại ranh giới đã cô lập sẵn. Với chế độ dry-run, phải quan sát thực tế xem nó có thật sự bỏ qua network/disk không.
- **Cleanup:** chỉ dọn tiến trình và thư mục tạm do phiên chạy tạo ra, tuyệt đối không kill theo tên tiến trình chung và không xóa mất thư mục chứa bằng chứng.
- **Helpers:** mọi script đi kèm phải có quyền thực thi và ghi rõ cách gọi trong `SKILL.md`.

## 3. Khởi tạo feature map

Tạo `.agents/skills/verify-<app>/features/README.md` và 1 file cho từng tính năng chính (khởi đầu 3 đến 5 tính năng quan trọng nhất) theo mẫu trong [`references/feature-map-example/`](references/feature-map-example/). Mỗi file dùng 4 mục H2: `Sub-features`, `How to get to it (user POV)`, `Driving it with <harness>`, và `Gotchas`. Không làm yếu kịch bản test khi thiếu precondition; ghi rõ lỗi và lý do vào `Gotchas`.

## 4. Chứng minh skill trước khi bàn giao

Chạy thử trọn vẹn quy trình vừa viết một lần: launch -> doctor -> drive ít nhất 1 tính năng trong map -> thu bằng chứng -> cleanup -> xác nhận bằng chứng vẫn còn nguyên ở đường dẫn đã khai báo. Chạy cleanup sau cả những lần thử thất bại để không bỏ sót process/port treo. Nếu chỉ chạy thử trên môi trường thay thế, liệt kê rõ các bước chưa được kiểm chứng trên môi trường đích thật.

## 5. Gợi ý vòng bảo trì

Giới thiệu `/maintain-verification-skill` để giữ feature map luôn khớp khi ứng dụng thay đổi.
