---
name: principle-separate-before-serializing-shared-state
description: "Áp dụng khi nhiều concurrent actors có thể ghi vào cùng file, branch, key hoặc state object. Loại bỏ việc ghi chung trước; chỉ serialize bằng cơ chế cấu trúc khi một shared writer là invariant thực sự."
disable-model-invocation: true
---

# Separate Before Serializing Shared State

Khi nhiều actor chạy song song có khả năng ghi vào cùng file, branch, key hoặc object, trước tiên hãy hỏi chúng có thực sự cần một object chung hay chỉ đang phát hành các dữ kiện độc lập. Mặc định cấp cho mỗi actor một file, key, branch hoặc thư mục trạng thái riêng (như Git worktree riêng), rồi chỉ merge ở điểm đọc. Hai worker cùng ghi hai field khác nhau vào chung một file `state.json` vẫn là shared mutation.

Chỉ khi một mục tiêu ghi chung là invariant thực sự, hãy serialize bằng cơ chế cấu trúc (lockfile, single writer, sequential phases, compare-and-swap). Lời dặn trong prompt không phải là concurrency control, và câu "ta cần một cái lock" là tín hiệu cần kiểm tra lại xem có tách ra được không trước.
