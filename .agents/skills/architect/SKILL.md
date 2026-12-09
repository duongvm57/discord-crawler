---
name: architect
description: "Phác thảo types, signatures và cấu trúc module trước khi viết code, rồi theo sát trong khi triển khai. Dùng cho /architect, 'architect this', 'design this', hoặc công việc phức tạp mà lao vào code ngay sẽ khóa cứng shape sai."
disable-model-invocation: true
---

# Architect

Trước khi viết code, lần theo mọi thành phần hệ thống mà thay đổi chạm tới, phác thảo hai hình dạng kiến trúc khác nhau (types, signatures, module boundaries) và chọn phương án nơi mỗi mảnh state chỉ có một owner, mỗi tác vụ chỉ có một cách làm chuẩn, và caller cần biết ít thông tin nhất. Thiết kế lại thay vì chắp vá nếu các workaround lặp lại.

Với thiết kế lớn hoặc còn tranh cãi, chạy skill **arena** thay vì chỉ tự phác thảo một mình.
