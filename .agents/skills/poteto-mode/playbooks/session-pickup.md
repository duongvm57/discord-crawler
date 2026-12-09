### Session pickup

**Bạn sở hữu điểm tiếp quản (resume point). Đọc dấu vết trước đó, không làm lại từ đầu.**

1. Xác định dấu vết phiên trước: trạng thái và activity của các agent trong Paseo (`list_agents`, `get_agent_status`, `get_agent_activity`), transcript phiên hiện tại (chỉ đọc trong phạm vi workspace hiện tại, không đọc chéo project khác), file resume note hoặc branch đang làm dở. Đọc tổng quan metadata và các tin nhắn cuối trước, rồi lùi lại các điểm quyết định. Nếu log dài, giao worker Paseo tóm tắt timeline (**principle-guard-the-context-window**).
2. Tái dựng trạng thái vận hành: branch và worktree hiện có (`list_workspaces`, `git worktree list`), phần đã land (`git log`, `git diff`), các mục todo còn mở, và các quyết định đã chốt. Coi dấu vết trước là đầu vào có thẩm quyền, tránh tâm lý muốn tự làm lại từ đầu.
3. Đối chiếu phần đã xong với phần còn dang dở. Xác định rõ điểm tiếp quản; không chạy lại repro cũ hay làm lại phần đã hoàn tất.
4. Định tuyến phần việc còn lại sang playbook phù hợp (tiếp tục triển khai, hoàn tất khuyến nghị, xác nhận/điều chỉnh kết luận cũ, hoặc postmortem phiên lỗi). Playbook pickup kết thúc tại đây.
5. Xác minh lại các khẳng định kế thừa trên artifact thật theo mục tiêu ban đầu (**principle-prove-it-works**). Một báo cáo "xong" từ phiên trước chưa phải là bằng chứng.

**Báo cáo:** agent trước dừng ở đâu, bạn đã kế thừa gì so với phải làm lại (lý tưởng là không làm lại), điểm resume, và kết quả.
