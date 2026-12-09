---
name: recall
description: "Tái dựng ngữ cảnh làm việc gần đây từ lịch sử phiên Paseo, trạng thái git thực tế và các bản ghi chung (issues, docs, commits), rồi trả về bản tóm tắt hiện trạng gọn. Dùng cho 'recall my work on X', 'catch me up', 'where did I leave off'."
disable-model-invocation: true
---

# Recall (bản Paseo)

**Trước khi bắt đầu hoặc nối tiếp công việc, tái dựng ngữ cảnh gần đây của người dùng và trả về bản tóm tắt gọn hiện trạng cùng bước tiếp theo.**

Giữ ngắn và đúng trọng tâm. Chỉ đọc những luồng nằm trong phạm vi, rồi dừng.

Ngữ cảnh nằm ở hai nguồn: (1) lịch sử phiên làm việc và agent Paseo (`list_agents`, `get_agent_status`, `get_agent_activity`, transcript workspace hiện tại) ghi lại bạn đã làm và quyết định gì; (2) bản ghi chung (git log, branches, worktrees, issues, docs, error logs) ghi lại sự thật của mã nguồn và các lỗi/revert đã xảy ra. Không chỉ dựa vào trí nhớ phiên chat mà bỏ qua bản ghi chung.

1. **Phân loại rồi định tuyến:** nếu cần tiếp tục đúng 1 phiên trước cụ thể -> dùng playbook `session-pickup`. Nếu người dùng đã cung cấp đủ trạng thái (path, branch, thay đổi) -> dùng thẳng, bỏ qua bước đào lịch sử.
2. **Khóa phạm vi trước khi tìm:** chốt cửa sổ thời gian (mặc định 7 ngày gần nhất), chủ đề nếu có và workspace (mặc định workspace hiện tại, tuyệt đối không đọc chéo project khác khi không được yêu cầu). Nêu lại phạm vi đó.
3. **Thu thập lịch sử phiên:** kiểm tra `list_agents` và `list_workspaces` trong Paseo cùng lịch sử phiên hiện tại. Nếu có nhiều phiên dài cần lọc theo chủ đề, đẩy cho worker read-only qua Paseo để trả về từng khối chuẩn (chủ đề, mục tiêu, quyết định, việc còn mở, lỗi/chỉnh sửa, artifact). Giữ dữ liệu thô ở worker, chỉ mang kết luận về luồng chính.
4. **Quét bản ghi chung** mỗi khi chủ đề nhắc tới một tính năng, file, subsystem hoặc bug: kiểm tra `git log`, các branch/worktree, `ARCHITECTURE.md`, docs và issue tracker (nếu có).
5. **Xác minh đối chiếu trạng thái sống (live state):** kiểm tra mọi branch, commit, worktree hoặc PR tìm thấy bằng `git` / `gh` (nếu có remote).
6. **Viết bản tóm tắt đúng Output contract dưới đây.**

## Output contract

Đặt phần Capsule lên đầu, tiếp theo là trạng thái các luồng, vấn đề lặp lại, và bước đi tiếp theo:

- **Capsule:** tối đa 5 gạch đầu dòng về công việc này là gì và đang đứng ở đâu.
- **Threads:** mỗi luồng 1 dòng, gắn đúng 1 thẻ trạng thái: `[merged]`, `[in flight <branch>]`, `[verified, uncommitted]`, `[reverted]`, hoặc `[planned, not started]`.
- **Problems:** tối đa 5 vấn đề lặp lại (triệu chứng, bản sửa từng bị revert) để lần sau không dẫm lại vết xe cũ.
- **Next move:** hành động tiếp theo hữu ích nhất, cụ thể.

Áp dụng **unslop** cho bản tóm tắt và trích dẫn nguồn cụ thể (commit SHA, branch, agent ID, file).
