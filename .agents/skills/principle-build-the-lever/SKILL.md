---
name: principle-build-the-lever
description: "Áp dụng cho mọi công việc không tầm thường (edits, migrations, analyses, checks). Xây dựng công cụ thực thi hoặc chứng minh kết quả (codemod, script, generator hoặc skill cho worker) thay vì làm tay để reviewer có thể chạy lại."
disable-model-invocation: true
---

# Build the Lever

Khi công việc không tầm thường, xây công cụ làm hoặc chứng minh nó (codemod, script, generator hoặc check chạy lại được) thay vì làm thủ công. Tiêu chuẩn là độ phức tạp, không phải số lần lặp; chỉ bỏ qua công cụ với vài chỉnh sửa hiển nhiên.

- Làm tay đơn vị đầu tiên, sau đó xây công cụ và chứng minh bằng cách chạy lại trên chính đơn vị đó. Đảm bảo công cụ an toàn khi chạy lại (idempotent).
- Một công cụ tất định (deterministic tool) luôn tốt hơn fan-out thủ công. Khi cần fan-out, viết công thức, verification contract và ranh giới thành một tài liệu cố định mà worker chỉ đọc, không sửa.
- Áp dụng nguyên tắc này phải tạo ra một file thật (script, codemod, generator hoặc spec). Không có file trong diff nghĩa là chưa áp dụng. Commit nó nếu giá trị vượt ra ngoài phiên hiện tại.
- Viết script nhỏ nhất hoàn thành hoặc chứng minh được việc, tuyệt đối không dựng cả một framework.
