---
name: technical-writing
description: "Chuẩn viết tài liệu kỹ thuật nhiều lớp: cấu trúc Diátaxis, câu văn Google developer style, quy tắc chỉ dẫn STE, cú pháp rõ nghĩa Global English. Dùng cho /technical-writing hoặc khi viết/review docs, RFC, README, mô tả PR và commit message."
disable-model-invocation: true
---

# Technical writing

Viết sao cho một kỹ sư đang mệt vẫn hiểu ngay ở lần đọc đầu tiên.

- Cắt mọi từ không làm việc.
- Dùng từ ngắn, thông dụng ("dùng", không "tận dụng/ứng dụng").
- Ghi đúng tên symbol, file, flag hoặc command thật thay vì mô tả vòng vo.
- Không tự bịa biệt ngữ; giữ đúng thuật ngữ chuyên ngành chuẩn và giải thích trong lần xuất hiện đầu nếu cần.

## Nhịp câu

- Xen kẽ độ dài câu: tách câu mang 2 ý, giữ câu dài chỉ khi mang đúng 1 ý trọn vẹn.
- Cho phép quan điểm phân tích trong tài liệu giải thích (Explanation); giữ tài liệu tra cứu (Reference) khô, chính xác.
- Nói cụ thể: thay vì "thay đổi schema có thể gây lỗi", viết "đổi tên cột làm lỗi build".

## Chọn đúng chế độ trước (Diátaxis)

Mỗi tài liệu giữ 1 chế độ duy nhất, không trộn lẫn:
- **Tutorial (học bằng thực hành):** nêu rõ người đọc sẽ dựng được gì; mỗi bước có kết quả quan sát được.
- **How-to (các bước tới mục tiêu):** giải quyết vấn đề cụ thể, chỉ tập trung vào hành động.
- **Reference (tra cứu sự kiện):** chỉ mô tả đầy đủ, khô, chính xác, phản ánh đúng cấu trúc của đối tượng.
- **Explanation (hiểu bản chất và lý do):** bối cảnh, quyết định thiết kế, ràng buộc, phương án thay thế.

## Cách viết câu rõ ràng (Google style + STE + Global English)

- Dùng câu chủ động, nêu rõ chủ thể thực hiện hành động.
- Viết hướng dẫn ở dạng mệnh lệnh trực tiếp; đặt điều kiện hoặc cảnh báo *trước* bước hành động; đặt trường hợp phổ biến lên đầu.
- Một câu chỉ mang một chỉ dẫn hoặc một ý; tách câu quá dài.
- Không dùng buzzword, không viết kiểu "đơn giản chỉ cần", "dễ dàng", "nhanh chóng" trong hướng dẫn thao tác.
- Tiêu đề dạng sentence case, không nhảy cấp heading; dùng danh sách đánh số cho chuỗi thứ tự và gạch đầu dòng cho danh sách không thứ tự.
- Đưa code vào code font, dùng cùng một tên cho cùng một khái niệm xuyên suốt tài liệu, tránh đại từ mơ hồ ("điều này", "nó" trỏ cả mệnh đề), không dùng dấu chấm phẩy hay gạch ngang dài nối câu.

## Quy tắc áp dụng trong repo

- Luôn chạy qua skill **unslop** cho mọi tài liệu.
- Mô tả PR/handback và commit message cũng tuân theo các lớp trên (trừ Diátaxis): đọc xong trong dưới 1 phút, không dán log dài hay bảng lớn mà trỏ link ra file riêng.
- Mọi con số đếm hoặc cây thư mục phải đúng tại thời điểm commit và kèm lệnh tái tạo nếu cần.
