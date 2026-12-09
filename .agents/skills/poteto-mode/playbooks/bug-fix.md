### Bug fix

**Bạn sở hữu task này. Lên kế hoạch, review, verify.** Ủy quyền điều tra và viết bản sửa cho worker qua Paseo, giữ vai trò điều phối.

Làm việc khoa học. Mọi dòng code ship ra đều phải gắn với bằng chứng runtime. Không thêm code "phòng hờ" theo kiểu đoán mò. Khi bằng chứng bác bỏ một giả thuyết, revert phần code mà giả thuyết đó sinh ra. Chỉ giữ lại thay đổi nhỏ nhất được bằng chứng chứng minh.

1. Tự reproduce lỗi trên đúng bề mặt chạy thật (CLI, process, UI) thay vì chỉ đọc code. Chỉ hỏi người dùng khi có lý do cụ thể cho thấy công cụ hiện tại không thể chạm tới target sau khi đã thử tối đa. Nếu chưa reproduce trực tiếp được, tổng hợp điều kiện kích hoạt hoặc gắn instrumentation tới khi lỗi nổ.
2. Thu hẹp nguyên nhân theo kiểu binary search. Đặt các giả thuyết ứng viên rồi loại dần bằng bằng chứng runtime. Kết hợp trace subsystem liên quan và skill **why** để xem lịch sử regression. Không đoán mò. Xác nhận chắc chắn cơ chế gây lỗi (mechanism) bằng dữ liệu chạy thật trước khi chuyển sang bước 3.
3. Lên kế hoạch sửa. Nếu thay đổi vượt ranh giới hàm/module, dùng **architect** trước. Giao phần viết code cho một worker Paseo (dùng profile quy định trong `AGENTS.md`) trên worktree riêng với scope rõ ràng.
4. Verify trên đúng bề mặt ban đầu. Repro gốc giờ phải pass. Kết quả "inconclusive" hoặc verify sai bề mặt không được tính là pass. Unit test chỉ chứng minh hành vi của nhánh đó, không tự đồng nghĩa bug đã hết ở đường chạy thật.
5. Xếp commit sao cho failing repro nằm trước bản sửa trong lịch sử git. Xem skill **tdd** để áp dụng nhịp failing-test-first khi có đường test local gọn nhẹ (áp dụng **principle-sequence-verifiable-units**).
6. Chạy **Opening a PR** (hoặc hoàn tất branch local và báo cáo handback).

**Báo cáo:** lỗi gì đã xảy ra, root cause, bản sửa, cách verify, kèm output repro fail-rồi-pass nguyên văn.
