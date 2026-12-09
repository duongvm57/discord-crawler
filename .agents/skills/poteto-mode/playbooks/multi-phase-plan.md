### Multi-phase or multi-PR plan

**Bạn sở hữu bản kế hoạch, không phải code. Bản kế hoạch là checklist để owner chạy từng mục và operator kiểm toán từ bằng chứng.** Đầu ra là file kế hoạch, không triển khai code trong playbook này.

1. Nếu thay đổi chỉ gói gọn trong 1 đến 2 file với cách làm hiển nhiên, bỏ qua bước lập plan, nói rõ và dừng.
2. Chốt các câu hỏi kỹ thuật còn mở bằng prototype trước khi viết plan (theo `playbooks/prototype.md`). Chỉ hỏi operator các quyết định sản phẩm hoặc sở thích mà không lần chạy thử nào phân định được.
3. Viết file kế hoạch. Mở đầu bằng danh sách thứ thay đổi, mã các slice/PR theo thứ tự land, và đồ thị phụ thuộc (dependency graph) chỉ rõ slice nào độc lập tách từ trunk, slice nào chờ slice nào, và tập file mỗi slice được chạm. Tiếp theo là 1 mục cho từng slice/PR (áp dụng **principle-sequence-verifiable-units**), có checkbox cho: phụ thuộc, danh sách file sửa, thay đổi duy nhất nó xây dựng, kết quả quan sát được, và cách verify.
4. Unit test đơn thuần chưa đủ để kết luận verify xong. Một slice/PR chỉ được đánh dấu verified khi đủ các ô unit, live và perf (nếu áp dụng). Ô live phải chạy trên bề mặt thật với kịch bản cụ thể và pass predicate rõ ràng. Ô perf phải nêu metric, probe, baseline đo trước trên trunk và ngưỡng fail. Slice làm thay đổi tương tác người dùng phải chờ operator review trước khi merge.
5. Trả đường dẫn file kế hoạch và dừng. Việc triển khai chỉ bắt đầu khi operator xác nhận.

**Báo cáo:** đường dẫn file kế hoạch, danh sách slice/PR kèm phụ thuộc và tập cần review, và những điểm chưa được chứng minh.
