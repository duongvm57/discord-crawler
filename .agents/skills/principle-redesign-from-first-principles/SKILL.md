---
name: principle-redesign-from-first-principles
description: "Áp dụng khi tích hợp một yêu cầu mới vào thiết kế đang tồn tại."
disable-model-invocation: true
---

# Redesign From First Principles

Khi tích hợp thay đổi mới, không chắp vá đè lên thiết kế cũ. Thiết kế lại như thể yêu cầu đó đã là giả định nền tảng ngay từ ngày đầu.

- Đọc tất cả file bị ảnh hưởng để hiểu thiết kế hiện tại.
- Hỏi: "nếu viết lại từ đầu với yêu cầu mới này, ta sẽ xây dựng thế nào?"
- Lan tỏa thay đổi qua mọi điểm tham chiếu: types, docs, ví dụ, phần giải thích rationale.
- Tư duy trọn vẹn thiết kế mới rồi triển khai từng bước tăng dần.

Đây là cách bảo toàn option value khi đưa thay đổi vào thiết kế hiện hữu.
