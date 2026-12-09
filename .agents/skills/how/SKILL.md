---
name: how
description: "Dùng cho câu hỏi 'X hoạt động thế nào', code walkthrough trước khi sửa, và câu hỏi về vị trí/ownership/layering ('đặt ở đâu', 'module nào sở hữu'). Giải thích kiến trúc subsystem và luồng chạy thực tế. Dùng why cho lý do thiết kế."
disable-model-invocation: true
---

# How (bản Paseo)

Khám phá codebase để trả lời câu hỏi "X hoạt động thế nào?".

Nếu phạm vi còn mơ hồ, nêu rõ cách hiểu của bạn rồi khám phá luôn để người dùng điều chỉnh nếu cần.

## 1. Giải thích

Nếu phạm vi lớn hoặc dễ làm đầy context, spawn một worker read-only qua Paseo `create_agent` (cấm sửa file, dùng profile trong `AGENTS.md`), hoặc đọc trực tiếp nếu phạm vi hẹp. Brief cho worker:

> Bạn đang viết bản giải thích kiến trúc cho một kỹ sư senior chưa từng đọc vùng mã nguồn này. Khám phá codebase và trình bày rõ ràng để họ nắm được mental model vững chắc và có thể bắt tay vào sửa ngay một cách tự tin. Chỉ đọc, không sửa bất kỳ file nào.

## 2. Trình bày

Trình bày đầu ra rõ ràng kèm trích dẫn file/symbol thực tế; chỉ biên tập nhẹ để hợp ngữ cảnh hội thoại, không viết lại làm sai lệch dữ kiện.
