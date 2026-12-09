---
name: principle-fix-root-causes
description: "Áp dụng khi debug. Truy ngược từng triệu chứng về điểm đầu tiên hệ thống đi sai và sửa tại đó. Một guard chỉ là bản sửa khi trạng thái nó chặn là hợp lệ."
disable-model-invocation: true
---

# Fix Root Causes

Sửa đúng điểm phát sinh lỗi, không sửa chỗ triệu chứng lộ ra. Root cause là điểm đầu tiên hệ thống làm điều không nên làm hoặc không xử lý một trạng thái mà nó phải xử lý.

- Reproduce trước. Hỏi "tại sao" liên tiếp tới khi câu trả lời là một quyết định sai trong mã nguồn. Khi bị kẹt, gắn instrumentation và đọc state thực tế.
- Hỏi xem trạng thái gây triệu chứng có hợp lệ không. Nếu hợp lệ, xử lý ngay chỗ code vỡ. Nếu trạng thái đó không bao giờ được phép tồn tại, đặt check tại điểm vỡ chỉ che giấu bug -> phải truy ngược xem cái gì đã tạo ra trạng thái sai đó. Guard thừa, retry bừa, nuốt lỗi, clamp giá trị và vứt state là những cách phổ biến che giấu bug.
- Sửa cả pattern, không chỉ một vị trí đơn lẻ. Tìm mọi nơi khác mắc cùng lỗi.
- Nếu sự thật quyết định mất công đào sâu mới thấy, đề xuất một tín hiệu rẻ tiền chạy thường trực giúp phát hiện ngay từ cái nhìn đầu tiên.
