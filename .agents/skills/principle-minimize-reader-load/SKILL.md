---
name: principle-minimize-reader-load
description: "Áp dụng khi review hoặc chỉnh cấu trúc code khó lần theo. Đếm số layer giữa câu hỏi và câu trả lời cùng hidden state người đọc phải nhớ; gộp các one-caller wrapper và thu hẹp mutable scope."
disable-model-invocation: true
---

# Minimize Reader Load

Reader load là công sức một người đọc phải bỏ ra để hiểu mã nguồn. Nó gồm hai trục độc lập: số layer phải lần qua từ câu hỏi tới câu trả lời, và lượng hidden/mutable state phải giữ trong đầu. Phải kiểm soát cả hai.

- Gộp các layer chỉ chuyển tiếp: wrapper có 1 caller, adapter không có implementation thứ hai, pass-through methods -> inline luôn.
- Thu hẹp phạm vi state: trả về giá trị (return) thay vì mutate, biến cục bộ thay cho field, field thay cho module state, module state thay cho global. Tính suy diễn (derive) thay vì đồng bộ tay (sync).
- Đặt invariant một lần tại boundary, không lặp lại ở mọi consumer.

Phép thử: một người mới đọc có trả lời được "X đến từ đâu?" và "cái gì có thể làm đổi X?" trong dưới 30 giây không? Nếu không, cắt bớt layer hoặc cắt bớt state.
