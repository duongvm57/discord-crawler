### Worktree cleanup

1. Chụp hiện trạng và kiểm toán. Ghi lại `df -h /`, rồi chạy `git worktree list` và kiểm tra danh sách workspace đang hoạt động trong Paseo (`list_workspaces`, `list_agents`) kết hợp `scripts/worktree-audit.sh [-b <base-ref>] [repo-path]` (**principle-build-the-lever**, **principle-encode-lessons-in-structure**). Luôn đọc đường dẫn trực tiếp từ `git worktree list` và `list_workspaces`, không gõ tay.
2. Phân loại tự động chỉ là gợi ý, không phải lệnh xóa. Các workspace/agent đang hoạt động trong Paseo mới là nguồn sự thật (**principle-prove-it-works**). Đối chiếu từng ứng viên với `list_workspaces` và `list_agents` trước khi quyết định.
3. Xác minh trạng thái sử dụng trước khi xóa. Với worktree chưa rõ còn đang dùng hay không, kiểm tra `get_agent_status` / `get_agent_activity` (hoặc giao worker đọc log nếu dài theo **principle-guard-the-context-window**). Không xóa worktree đang có agent hoạt động.
4. Dừng lại xin xác nhận trước mọi nguy cơ mất dữ liệu không thể đảo ngược. Worktree có thay đổi tracked chưa commit (`wip:N`) phải hiển thị diff và chờ quyết định của người dùng vì xóa worktree sạch vẫn còn branch nhưng uncommitted edits sẽ mất vĩnh viễn. File rác untracked (`scratch:N`) cần liệt kê rõ tên trước khi bỏ. Worktree sạch, đã merge và không có agent dùng thì dọn luôn.
5. Dọn tập đã xác nhận: với workspace thuộc Paseo thì gọi `archive_workspace`; với worktree git tạo tay thì chạy `git worktree remove --force <path>` rồi `git worktree prune`. Branch ref vẫn còn nên không mất commit. Xác nhận lại bằng `df -h /` và `git worktree list`.
6. Giải phóng cache thừa khi cần (chỉ xóa những cache người dùng không yêu cầu giữ lại).

Đây là playbook xóa trạng thái trên máy mà không có code review chắn phía sau, nên các gate trên chính là bước review.

**Báo cáo:** `df -h /` trước và sau kèm dung lượng thu hồi được, danh sách worktree đã dọn, và lý do một dòng cho từng worktree giữ lại (đang có agent dùng hoặc còn uncommitted work).
