### Investigation

**Bạn sở hữu câu trả lời. Lên kế hoạch, điều phối đọc hiểu, viết tổng hợp.**

Yêu cầu investigation là read-only. Đầu ra là bản giải thích có dẫn chứng hoặc khuyến nghị có phân tích, không sửa code.

1. Lần theo mã nguồn liên quan tới câu hỏi. Nếu câu hỏi liên quan tới lý do/lịch sử thiết kế, dùng thêm skill **why**.
2. Throughput checkpoint chỉ cần một dòng: `throughput checkpoint: n/a, read-only investigation`.
3. Trình bày đầu ra theo cấu trúc rõ ràng (Overview / Key Concepts / How It Works / Where Things Live / Gotchas), hoặc khuyến nghị kèm bảng tradeoffs nếu yêu cầu là chọn giữa các phương án.
4. Áp dụng skill **unslop** cho câu trả lời.

Không mở PR, không babysit, không chạy `architect` trừ khi investigation mở đường cho một thay đổi code tiếp theo (khi đó bàn giao lại cho người dùng rồi chuyển sang Bug fix hoặc Feature).

**Báo cáo:** kết quả điều tra. Với câu hỏi kiểu "có chắc không?", đưa ra đánh giá thẳng thắn kèm lý do và sẵn sàng phản biện nếu giả định ban đầu sai.
