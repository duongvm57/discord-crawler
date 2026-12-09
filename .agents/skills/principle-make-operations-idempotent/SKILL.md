---
name: principle-make-operations-idempotent
description: "Áp dụng khi thiết kế command, bước lifecycle hoặc vòng lặp xử lý chạy trong điều kiện có thể crash, restart và retry. Hội tụ về cùng end state bất kể lần chạy trước dừng dở ở đâu."
disable-model-invocation: true
---

# Make Operations Idempotent

Thiết kế mọi thao tác thay đổi trạng thái sao cho dù chạy bao nhiêu lần và lần trước crash ở bất kỳ điểm nào cũng đều hội tụ về đúng trạng thái đích.

Suy ra từng bước từ trạng thái hiện có trên thực tế, không dựa vào giả định lần trước định làm gì. Đọc current state, so với goal và chỉ áp dụng phần chênh lệch.

Mọi dấu vết một lần chạy có thể bỏ lại (lock, file tạm, bản ghi dở dang, job đã claim) phải có bằng chứng để lần chạy sau nhận ra là stale bất kể điểm crash. Ghi ra đường dẫn tạm rồi atomic rename vào vị trí đích.

Phép thử: điều gì xảy ra nếu thao tác này chạy 2 lần? Điều gì xảy ra nếu lần trước crash tại từng dòng có thể? Nếu kết quả phụ thuộc vào rác còn sót lại, bổ sung bước reconciliation.
