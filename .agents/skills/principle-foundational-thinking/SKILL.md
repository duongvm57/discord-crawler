---
name: principle-foundational-thinking
description: "Áp dụng trước khi viết logic: chọn core types và data structures, sắp xếp thứ tự scaffold trước feature, và xác định trạng thái dùng chung giữa các concurrent actors. Chốt đúng cấu trúc dữ liệu để code phía sau trở nên hiển nhiên."
disable-model-invocation: true
---

# Foundational Thinking

Chốt đúng data shape trước khi viết logic. Định nghĩa core types sớm, lần theo mọi access pattern và chọn cấu trúc dữ liệu khớp với luồng xử lý chủ đạo. Tái sử dụng cấu trúc (DRY the structure), không ép gom từng dòng.

Trước khi chia sẻ state giữa nhiều actor, hãy hỏi chuyện gì xảy ra nếu actor khác sửa đồng thời. Nếu câu trả lời không phải là "không sao cả", hãy cô lập nó.

Xây scaffold trước. Mọi thứ hỗ trợ cho các phase sau (CI, tests, shared types) đi trước sau khi đã xóa dead code. Giữ mỗi commit nhỏ và phục vụ một mục đích duy nhất.
