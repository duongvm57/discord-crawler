---
name: principle-prove-it-works
description: "Áp dụng sau khi hoàn thành task, trước khi tuyên bố xong. Verify trực tiếp trên artifact thật (chạy tính năng, đọc giá trị thật, kiểm tra diff), không tin proxy, self-report hay 'biên dịch được'."
disable-model-invocation: true
---

# Prove It Works

Kiểm chứng mọi đầu ra bằng cách kiểm tra trực tiếp artifact thật: chạy tính năng, đọc giá trị thực tế, soát diff. Các proxy (file mtime, tự báo cáo, output cũ từ cache, "biên dịch được") không được tính. Khi một kiểm tra thất bại, nghi ngờ phương pháp quan sát trước khi kết luận về hệ thống.

Viết script cho bước kiểm tra bất cứ khi nào có thể. Một script tất định chạy lại được tốt hơn một lần nhìn bằng mắt. Để output ở nơi người dùng kiểm tra được và chỉ commit script khi cần giữ vết kiểm toán lâu dài.
