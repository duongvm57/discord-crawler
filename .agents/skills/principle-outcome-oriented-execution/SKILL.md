---
name: principle-outcome-oriented-execution
description: "Áp dụng trong các đợt rewrite và migration có kế hoạch với ranh giới phase rõ ràng. Hội tụ thẳng về kiến trúc đích; không giữ các trạng thái trung gian mượt mà bằng compatibility code dùng một lần."
disable-model-invocation: true
---

# Outcome-Oriented Execution

Tối ưu cho trạng thái đích có thể kiểm chứng thay vì tốn công giữ mượt mọi trạng thái trung gian.

**Lý do:** Ép từng bước trung gian phải ổn định trọn vẹn thường đẻ ra compatibility code tạm thời rồi biến thành nợ kỹ thuật dài hạn. Hội tụ về kiến trúc đích và chứng minh tính đúng đắn tại các mốc verification rõ ràng.

**Quy tắc cốt lõi:**
- Ưu tiên tính toàn vẹn của end state hơn sự ổn định tạm thời ở bước chuyển tiếp.
- Chấp nhận gián đoạn trung gian khi đã được lên kế hoạch, khoanh scope và có thể revert.

**Ràng buộc an toàn:**
- Chỉ dùng cho rewrite và migration có ranh giới phase rõ ràng.
- Khai báo trước vị trí được phép tạm thời gãy.
- Giữ các check tín hiệu cao cho vùng đang chạm trong lúc chuyển đổi.
- Yêu cầu verify tĩnh và runtime đầy đủ khi hoàn tất kế hoạch.
