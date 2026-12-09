---
name: correct
description: "Tìm các lỗi mà agent lặp lại nhiều lần trong repo này và triệt tiêu chúng bằng cấu trúc: ưu tiên kiến trúc -> types -> lint chỉ rõ cách sửa -> test -> tài liệu viết sau cùng. Chứng minh mỗi check đều fail trên lỗi thật từng xảy ra. Dùng cho /correct."
disable-model-invocation: true
---

# Correct

Khi operator phải nhắc agent sửa đi sửa lại cùng một kiểu lỗi trong repo, hãy sửa cấu trúc repo để agent tiếp theo không thể mắc lại lỗi đó.

Giả định mọi contributor là một agent chỉ nhìn thấy các file nó mở, sao chép ví dụ gần nhất và đi con đường ngắn nhất để biên dịch được. Thiết kế repo sao cho một thay đổi trông có vẻ đúng khi nhìn cục bộ cũng đúng cho cả repo.

## Tìm các lớp lỗi (mistake classes)

Đọc lịch sử commit gần đây, revert, review comment, file hướng dẫn agent và các comment giải thích workaround. Nhóm các lỗi thành lớp; một lớp được tính khi đã xảy ra từ 2 lần trở lên.

## Xử lý từng lớp ở tầng cao nhất có thể

1. **Triệt tiêu bằng kiến trúc:** mỗi mảnh state một owner, mỗi tác vụ một đường làm chuẩn, ẩn internals để import sai bị lỗi, thay danh sách đồng bộ tay bằng một source of truth duy nhất, xóa cách làm cũ và dead code dễ bị copy.
2. **Cưỡng chế bằng types để code sai không biên dịch được:** nếu code sai vẫn biên dịch được, thêm lint hoặc check CI mà thông báo lỗi nêu đích danh file, type hoặc hàm cần dùng thay thế.
3. **Test hành vi:** sửa hoặc xóa mọi test vẫn pass khi hành vi hỏng hoặc fail khi chỉ đổi nội bộ.
4. **Viết docs hoặc rule trong `AGENTS.md` sau cùng**, chỉ dành cho những phán đoán chủ quan (vì agent bỏ qua docs sẽ không bị trình biên dịch chặn).

## Sửa và chứng minh

Xử lý ngay các lớp lỗi hay gặp nhất, mỗi lớp một commit riêng. Chứng minh mỗi check mới thực sự fail trên một lỗi thật trong quá khứ. Chạy cùng lệnh ở local và CI. Mọi ngoại lệ phải gắn ngay trên dòng vi phạm kèm lý do, hạn hết hiệu lực và xác nhận của người dùng.

## Duy trì bảng quy tắc

Giữ một bảng trong `AGENTS.md` ghép từng quy tắc với cơ chế cưỡng chế nó. Khi operator sửa sai bạn, sửa lỗi và cập nhật bảng. Nếu quy tắc đã có trong bảng nhưng chưa có cơ chế cưỡng chế và lỗi vẫn lặp lại, nâng cấp lên tầng cao hơn ngay trong cùng thay đổi. Xóa quy tắc khỏi bảng khi lỗi không còn khả năng xảy ra.

**Báo cáo:** từng lớp lỗi kèm bằng chứng, tầng xử lý đã chọn, và lý do tầng cao hơn không áp dụng được.
