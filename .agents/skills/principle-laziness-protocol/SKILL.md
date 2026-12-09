---
name: principle-laziness-protocol
description: "Áp dụng khi refactor, đánh giá kích thước diff, hoặc có xu hướng thêm abstraction, layer hay signal threading. Ưu tiên xóa bớt và chọn thay đổi nhỏ nhất giải quyết được vấn đề."
disable-model-invocation: true
---

# Laziness Protocol

- **Gom điểm quyết định về một chỗ.** Không lặp lại cùng một quyết định ở nhiều nơi; đặt sau một source of truth duy nhất và truyền kết quả đi bằng một flag/value đơn giản.
- **Tối thiểu hóa diff.** Thực hiện thay đổi nhỏ nhất giải quyết triệt để vấn đề. Ít dòng code rõ ràng luôn thắng boilerplate "đẹp mã".
