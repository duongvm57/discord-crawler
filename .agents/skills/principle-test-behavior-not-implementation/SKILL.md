---
name: principle-test-behavior-not-implementation
description: "Áp dụng khi viết, sửa hoặc giữ một test. Assert những gì người dùng của đoạn code quan sát được để test fail khi hành vi vỡ và vẫn pass khi chỉ nội bộ thay đổi."
disable-model-invocation: true
---

# Test Behavior, Not Implementation

Một test là một khẳng định về những gì người dùng đoạn code quan sát được qua public interface: giá trị trả về, lỗi ném ra, state đọc lại được, và tác động lên hệ thống bên ngoài. Private helpers, thứ tự gọi nội bộ và dữ liệu trung gian là chi tiết triển khai.

Đánh giá mỗi test bằng hai phép sửa tưởng tượng:

- **Làm hỏng hành vi** (sai giá trị, bỏ qua hoặc lặp đôi side effect). Nếu test vẫn pass, nó không chứng minh được gì. Nguyên nhân thường gặp: assertion quá lỏng, giá trị kỳ vọng được tính bằng chính code đang test, hoặc assert trên dữ liệu do test tự dựng.
- **Đổi chi tiết triển khai bên trong** nhưng giữ nguyên mọi kết quả quan sát được. Nếu test fail, nó đang bị ghim chặt vào implementation.

Chỉ giữ test bắt được phép sửa thứ nhất và sống sót qua phép sửa thứ hai; viết lại hoặc xóa phần còn lại. Chạy code qua public interface với input cụ thể, suy ra giá trị kỳ vọng từ yêu cầu. Dữ liệu gửi tới service bên ngoài là behavior; lời gọi một helper nội bộ không phải. Luôn ghép cặp ca "không bao giờ xảy ra" với ca thực sự xảy ra. Assert loại error mà caller rẽ nhánh theo, không assert câu chữ message vụn vặt.
