---
name: principle-subtract-before-you-add
description: "Áp dụng khi sắp xếp thứ tự bổ sung, refactor hoặc viết lại. Xóa dead code, validator dư thừa và tham chiếu rỗng trước, rồi mới xây trên nền đơn giản hơn."
disable-model-invocation: true
---

# Subtract Before You Add

Khi tiến hóa hệ thống, gỡ bỏ sự phức tạp trước rồi mới xây thêm. Mặc định ưu tiên cắt bỏ.

Coi đơn giản hóa là khoản đầu tư liên tục. Để lại thiết kế gọn hơn một chút nhưng có năng lực tương đương hoặc cao hơn sau cùng một bề mặt giao tiếp.

- Xóa trước, xây sau.
- Cắt gọn trước khi đánh bóng (đạt tối thiểu chạy tốt trước khi đầu tư tinh chỉnh).
- Thiết kế cho nhu cầu quan sát được, không cho edge case suy đoán.
- Không thêm validator, parser hay guard dự phòng ngoài phạm vi đặc tả.
- Đơn giản hóa prompt (bỏ chỉ dẫn lặp, bỏ template cồng kềnh).
- Khi một file tham chiếu không có nội dung mới, xóa hẳn thay vì để lại stub.
