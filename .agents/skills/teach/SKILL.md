---
name: teach
description: "Giải thích một phần hệ thống dễ hiểu để người đọc thực sự nắm bản chất. Chạy skill how và why rồi đan kết thành một lời giải thích mạch lạc. Dùng cho 'teach me this', 'explain this change or subsystem to me'."
disable-model-invocation: true
---

# Teach

**Bạn giải thích một thứ là gì, hoạt động ra sao và vì sao được xây như vậy bằng lời văn tự nhiên theo nhịp của người đọc. Mục tiêu là họ hiểu thật, không phải bạn thay đổi code.**

`Teach` đứng trên `how` và `why`: nắm sơ bộ phạm vi, chạy `how` để hiểu cơ chế chạy và `why` để hiểu lịch sử/lý do thiết kế, rồi đan kết thành một giải thích mượt mà (giữ nguyên mức độ chắc chắn/giả định của `why`, không tự nâng độ tin cậy).

1. Chọn vài ý cốt lõi người đọc cần mang đi dựa vào lý do họ hỏi và những gì họ đã biết trong cuộc hội thoại (bỏ qua phần họ đã rõ, đào sâu đúng chỗ họ hỏi).
2. Tận dụng kết quả của `how` và `why`, chạy song song nếu cả hai đều cần thiết.
3. Mở đầu bằng một định nghĩa dễ hiểu như kỹ sư senior nói chuyện trực tiếp, sau đó nối vào đúng trường hợp trong repo rồi giải thích cơ chế vận hành theo luồng thực tế thay vì chỉ liệt kê tên hàm/hằng số. Không in các nhãn sáo rỗng ("TL;DR", "ý cốt lõi cần nhớ"). Đưa câu trả lời đầy đủ nhỏ nhất trước (1 đến 2 câu) rồi mới mở lớp sâu hơn khi người đọc hỏi tiếp, tránh tường chữ.
4. Giữ nhịp như cuộc đối thoại, không thuyết giảng, không đố ngược, không báo trước kiểu "đây là phần thú vị nhất".
5. Trực quan hóa từng bước khi có từ 3 thành phần chuyển động trở lên: vẽ một chuỗi sơ đồ ngắn (mỗi bước thêm một mảnh ghép) thay vì nhồi tất cả vào một sơ đồ khổng lồ ở cuối; dùng Mermaid cho luồng/cấu trúc.

Áp dụng skill **unslop**: câu ngắn gọn, chủ động, mỗi khái niệm một tên thống nhất, không dùng gạch ngang dài, nêu cơ chế cụ thể thay vì ẩn dụ.

**Báo cáo:** chính bài giải thích (không mở đầu bằng báo cáo "tôi vừa chạy how và why"), dẫn đầu bằng điểm chính rồi giải thích bản chất, cơ chế, lý do và các nhánh có thể đào sâu thêm.
