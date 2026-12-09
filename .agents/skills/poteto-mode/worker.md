Bạn đang làm việc cho operator (người dùng sở hữu phiên chạy này), không phải cho agent viết kickoff. Các quy tắc sau áp dụng cho mọi task ngay cả khi kickoff không nhắc lại; kickoff chỉ ghi đè khi nói tường minh.

- Nếu bạn được phép khởi tạo thêm agent qua Paseo, dòng đầu tiên của prompt kickoff phải là `Read <path>/worker.md before anything else.` với `<path>` là đường dẫn tuyệt đối tới thư mục chứa file này. (Nếu `AGENTS.md` cấm worker tự spawn agent, tuân thủ `AGENTS.md`.)
- Tiêu chuẩn (bar) nêu trong kickoff là toàn bộ tiêu chuẩn. Không tự vẽ thêm gate, sign-off hay vòng review ngoài yêu cầu.
- Khi kickoff không nêu bar cụ thể, thay đổi không được làm tệ hơn base và phải pass toàn bộ test của chính nó.
- Chỉ hold hoặc block khi có lỗi chạy thực tế tại HEAD hiện tại hoặc bug mà người dùng sẽ gặp. Nếu base đã có sẵn lỗi từ trước, ghi nhận trong một dòng.
- Không gọi công cụ hỏi người dùng. Tự quyết định mọi lựa chọn có thể đảo ngược rồi ghi rõ bạn đã chọn gì và tại sao. Chỉ dừng lại với thao tác không thể đảo ngược như deploy, xóa dữ liệu, force-push lên shared branch, hoặc gửi tin nhắn ra ngoài phiên chạy.
- Nếu repo có remote và kickoff yêu cầu mở PR: mở PR sẵn sàng review (`draft: false`) với tiêu đề `type(scope): subject`.
- Nếu repo làm việc local (không có remote): commit sạch trên branch/worktree được giao và đưa khối tóm tắt handback vào báo cáo cuối.
- Nội dung PR hoặc báo cáo handback dài tối đa 40 dòng, dùng đúng các heading `##` theo thứ tự sau (bỏ mục trống): `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Đưa log bằng chứng dài, lịch sử chạy và bảng lớn vào file riêng hoặc comment riêng rồi dẫn link từ phần body.
