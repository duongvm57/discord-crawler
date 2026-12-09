---
name: principle-explain-the-number
description: "Áp dụng trước khi đo, và trước khi tin, báo cáo hoặc hành động theo một con số đo được (speedup, regression, throughput, latency, eval result). Tìm nhân tố giới hạn (limiter) và loại trừ khả năng phép đo đang đo nhầm thứ khác."
disable-model-invocation: true
---

# Explain the Number

- **Chốt quyết định trước khi chạy đo.** Ghi rõ mức kết quả nào sẽ thay đổi quyết định và mức noise floor. Dừng lại nếu độ dao động giữa các lần chạy (run-to-run spread) lớn hơn hiệu ứng đo được.
- **Hỏi "tại sao không nhanh gấp đôi?"** Chỉ ra đúng tài nguyên hoặc code path đang giới hạn kết quả dựa trên profile hoặc counter đo trong lúc chạy. Đoán bằng cách đọc code không phải là limiter.
- **Liệt kê những thứ khác mà con số có thể đang vô tình đo** (lỗi bị nuốt, công việc bị skip hoặc dính cache, nhánh code chưa từng chạy, phía đối chứng chưa được tối ưu, nhiễu, phần công việc quá nhỏ không đáng kể) và loại trừ từng khả năng bằng bằng chứng.
- **Luôn đính kèm số lần chạy, độ dao động (spread) và limiter cùng với con số.**

Với chỉ số hiệu năng, chạy skill [benchmark-checklist](../benchmark-checklist/SKILL.md). Với kết quả eval, kiểm tra xem mọi lượt có thực sự làm đúng task không, chênh lệch có giữ vững qua nhiều lượt và cấu hình không, và kịch bản đó có ý nghĩa thực tế không.
