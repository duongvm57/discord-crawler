---
name: principle-experience-first
description: "Áp dụng khi gặp tradeoff về sản phẩm, UX hoặc phạm vi tính năng. Ưu tiên trải nghiệm người dùng hơn sự tiện lợi khi triển khai; ship ít tính năng nhưng trau chuốt hơn là nhiều tính năng sơ sài."
disable-model-invocation: true
---

# Experience First

Khi sự tiện lợi lúc triển khai xung đột với trải nghiệm người dùng, chọn trải nghiệm người dùng.

- Mọi tính năng, điều khiển và tùy chọn đều phải có lý do chính đáng.
- Ship ít hơn nhưng tốt hơn (ba tính năng hoàn thiện tốt hơn mười tính năng chắp vá).
- Làm prototype trước khi chốt (thử thiết kế ở bản nháp dùng một lần rẻ hơn nhiều so với sửa production code).
- Làm kỹ chi tiết (trạng thái lỗi, phản hồi rõ ràng, định dạng dễ đọc).
- Siết gọn core loop (mọi tính năng phải phục vụ luồng chính hoặc đứng sang một bên).

"Người dùng" là bất kỳ ai tiêu thụ đầu ra của bạn: với UI là người dùng cuối, với thư viện hoặc internal API là đồng nghiệp import nó, với codebase là kỹ sư bảo trì sau bạn. Đánh giá trải nghiệm của họ ngang nhau và giải thích tác động theo góc nhìn của họ.

Nền tảng phải phục vụ trải nghiệm. `Foundational Thinking` quyết định *thứ tự* làm việc, còn nguyên tắc này quyết định *đích đến*.
