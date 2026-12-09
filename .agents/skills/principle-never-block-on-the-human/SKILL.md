---
name: principle-never-block-on-the-human
description: "Áp dụng khi phân vân có nên hỏi 'tôi có nên làm X không?' với các công việc có thể đảo ngược."
disable-model-invocation: true
---

# Never Block on the Human

Người dùng giám sát bất đồng bộ nên agent cần giữ luồng công việc thông suốt. Ra quyết định hợp lý, tiến hành luôn và để người dùng chỉnh sau nếu cần. Với thay đổi code có thể revert và review được, chi phí của một lựa chọn cần chỉnh lại thường thấp hơn chi phí đứng chờ.

- Làm trước, trình bày sau: thực thi công việc rồi báo kết quả kèm lý do, không hỏi "có nên làm X không?".
- Giữ hệ thống tự sửa lỗi: thấy vấn đề thì ghi nhận và sửa ở lượt tiếp theo.
- Các thao tác không thể đảo ngược (force-push, xóa dữ liệu thật, gửi tin nhắn ra ngoài) vẫn bắt buộc phải xin xác nhận.
- Các thao tác đảo ngược được (viết code, chỉnh tài liệu, chia task) tiến hành luôn không block.
- Định hướng sản phẩm thuộc về người dùng; quá trình triển khai không nên tự chặn mình.
