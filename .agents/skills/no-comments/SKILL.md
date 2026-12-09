---
name: no-comments
description: "Rà soát và loại bỏ comment thừa, comment che giấu code xấu hoặc lint/TS suppression không chính đáng trong diff, đồng thời sửa root cause hoặc mã hóa ràng buộc bằng type/lint/test."
disable-model-invocation: true
---

# No comments (bản Paseo)

Rà soát toàn bộ comment và directive tắt cảnh báo (`@ts-expect-error`, `@ts-ignore`, `eslint-disable`) trong phạm vi diff để loại bỏ comment thừa và xử lý các điểm code khó hiểu mà comment đang cố che giấu.

## Phạm vi

Dùng danh sách file hoặc diff do caller truyền vào; mặc định lấy diff hiện tại so với `main`, bao gồm cả working tree.

## Các bước

1. **Rà soát góc nhìn độc lập:** giao phạm vi cho một worker read-only fresh-context qua Paseo (hoặc rà trực tiếp nếu diff rất nhỏ) để phân loại mọi comment và suppression trong diff thành:
   - **MUST KILL:** comment kể lại điều code đã nói rõ, comment biện hộ cho workaround, hoặc lint/TypeScript suppression bỏ qua lỗi đúng đắn/an toàn.
   - **KEEP (ngoại lệ có bằng chứng):** chỉ giữ comment ghi nhận ràng buộc bên ngoài mà mã nguồn không thể tự kiểm soát (ví dụ quirk của API/nền tảng ngoài, bug thư viện ghim phiên bản), có bằng chứng rõ ràng.
   - **RESHAPE / CONSTRAINT:** comment kiểu `IMPORTANT`, `do not remove`, `must keep in sync` cho thấy code đang thiếu invariant ở tầng type, kiến trúc hoặc test.
2. **Thẩm định kết quả rà soát:** không khôi phục comment giải thích code nội bộ; với comment dạng `IMPORTANT` hoặc `do not remove`, lần theo symbol hoặc chạy **why** để xác nhận có ràng buộc thực sự hay không. Nếu mơ hồ, xóa comment thay vì giữ lại cho yên tâm.
3. **Sửa lỗi đơn giản trực tiếp:** xóa dead path, bỏ tham số thừa hoặc dùng đúng API. Nếu cần đổi cấu trúc vượt ranh giới hàm, chạy **architect** trước khi sửa.
4. **Sửa root cause nhỏ nhất trong phạm vi:** gỡ bỏ các workaround được chỉ ra (**principle-fix-root-causes**, **principle-redesign-from-first-principles**). Không mở rộng phạm vi sang chỗ ngoài diff và không vá thêm symptom guard.
5. **Mã hóa ràng buộc (constraint comments):** với các comment ràng buộc có thật thuộc phần code mình kiểm soát, đề xuất hoặc thêm type, runtime check, test hoặc lint rẻ nhất để cưỡng chế ràng buộc đó rồi xóa comment.
6. **Báo cáo:** số comment đã xóa, comment được giữ lại kèm bằng chứng, các sửa đổi cấu trúc/root cause đã làm, các ràng buộc đã mã hóa và các mục ngoài phạm vi còn mở.
