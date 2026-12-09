---
name: ketchup-video
description: "Tóm tắt tiến độ giống /ketchup nhưng dựng một video slide ngắn có phụ đề cho phần diễn biến, kèm danh sách mục chờ quyết định bằng văn bản bên dưới. Dùng cho /ketchup-video."
disable-model-invocation: true
---

# Ketchup video

Tuân thủ [`/ketchup`](../ketchup/SKILL.md), nhưng thay phần tóm tắt và visuals bằng một video slide ngắn có phụ đề (xuất file tạm ngoài repo là ngoại lệ duy nhất của quy tắc read-only). Câu trả lời gồm: câu mở đầu, video nhúng, 1 dòng việc bạn còn tự làm tiếp được, và danh sách action items. Nếu render lỗi, báo 1 dòng và chỉ đưa phần action items.

## Thiết kế slides

Dùng screenshot, bản ghi, diff và số liệu thật từ công việc. Dùng tối đa 10 slide (càng ít càng tốt); mỗi slide truyền đạt đúng 1 ý và phát triển liên tục trên cùng một hình nền/bố cục nhất quán (cùng màu/hình mang cùng ý nghĩa). Không làm slide dạng danh sách gạch đầu dòng hay bảng trạng thái. Giữ chữ tối thiểu, không lặp lại dữ kiện giữa slide và phần chữ bên dưới.

## Phụ đề (Subtitles)

Mỗi slide có đúng 1 dòng phụ đề ngắn (~10 từ) giải thích ý nghĩa bức hình theo lời nói tự nhiên. Đặt phụ đề ở dải cố định dưới slide, không che nội dung hình, cỡ chữ đủ rõ khi xem ở khung chat.

## Render & Kiểm tra

Xuất một video ngang không tiếng (ví dụ `.mp4`) có chuyển động mượt giữa các slide, burn cứng phụ đề vào frame. Thời gian giữ mỗi slide (hold time, không tính hiệu ứng chuyển) tối thiểu 1 giây cho mỗi 3 từ mới mà slide thêm vào (không tính chữ bên trong screenshot). Trước khi gửi, kiểm tra 1 frame đại diện của từng slide ở cỡ khung chat và đo lại hold time thực tế để chắc chắn đọc kịp và không bị che chữ.
