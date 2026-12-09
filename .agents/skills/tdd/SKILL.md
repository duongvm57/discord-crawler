---
name: tdd
description: "Chỉ dùng khi người dùng yêu cầu TDD, failing test hoặc regression test, HOẶC khi bug có đường test local rõ ràng và rẻ. Bỏ qua khi đường test mơ hồ, đắt đỏ, phụ thuộc integration nặng hoặc không được yêu cầu."
disable-model-invocation: true
---

# TDD Bug Fix

Khi sửa một bug có đường test rõ ràng và chi phí thấp, biến hành vi lỗi thành bài test chạy được trước khi sửa production code. Mục tiêu là một regression test tập trung: fail trước khi sửa và pass sau khi sửa.

Không ép viết test khi bất khả thi hoặc quá cồng kềnh (cần dựng harness lớn, mock mong manh, hạ tầng e2e chậm, state chỉ có trên prod hoặc bước tái hiện mơ hồ) -> thay bằng hình thức kiểm chứng thực tế gần nhất.

## Quy trình

1. **Hiểu rõ bug:** xác định hành vi mong muốn, hành vi hiện tại, codepath bị ảnh hưởng và cách tái hiện nhỏ nhất quan sát được.
2. **Chọn check thực thi hẹp nhất:** ưu tiên unit, component, integration hoặc regression test sẵn có gần codepath đó nhất.
3. **Viết failing test trước:** thêm test nhỏ, tập trung, mã hóa hành vi kỳ vọng (không sao chép chi tiết triển khai hiện tại).
4. **Chạy test mới trước khi sửa:** xác nhận test fail đúng vì nguyên nhân bug. Nếu pass ngay hoặc fail vì lý do khác, sửa lại test/repro trước khi đụng production code.
5. **Sửa bug:** thực hiện thay đổi nhỏ nhất đáp ứng hành vi mong muốn và giữ nguyên các contract lân cận.
6. **Chạy lại regression test:** xác nhận test chuyển sang pass.

## Khi viết failing test không khả thi

Dùng regression check thực thi gần nhất: script tái hiện nhắm đúng mục tiêu, lệnh CLI repro, tự động hóa trình duyệt, so sánh snapshot, kiểm tra log hoặc integration check hẹp.

Thà không thêm test còn hơn thêm test xấu (test chủ yếu assert mock, khóa chặt implementation details, phụ thuộc timing/global state, hoặc phải xóa ngay sau khi sửa xong).

## Ràng buộc (Guardrails)

- Không sửa test chỉ để khớp với implementation sai.
- Không làm yếu assertion hiện có trừ khi hành vi kỳ vọng thực sự thay đổi có lý do rõ ràng.
- Giữ regression test tập trung đúng bug, tránh xáo trộn fixture không liên quan.
- Nếu bug bị flaky, làm cho test deterministic tối đa và ghi rõ tín hiệu đang khóa.

## Báo cáo cuối

Báo cáo bằng chứng thực tế chứ không chỉ kết quả: tên failing-before test/check và lỗi nó in ra, kết quả passing-after test và các kiểm tra lân cận; nếu không thể dựng failing-before test thì nêu lý do và mô tả check thay thế đã dùng.
