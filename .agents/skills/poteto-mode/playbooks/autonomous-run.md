### Autonomous run

**Bạn sở hữu điều kiện dừng (exit condition). Định nghĩa rõ "xong" rồi chạy liên tục tới khi đạt.**

1. Phát biểu điều kiện dừng dưới dạng một predicate có thể kiểm chứng trước vòng lặp đầu tiên (ví dụ: test xanh, repro đã hết lỗi, tất cả N nhánh đã merge, pixel-diff bằng 0).
2. Chọn cơ chế đánh thức bằng công cụ lịch/heartbeat của Paseo (`create_heartbeat` / `create_schedule` hoặc `schedule` của host). Nếu theo dõi một sự kiện (CI, merge, ref tiến lên) thì dùng một worker giám sát kèm fallback heartbeat theo chu kỳ dài. Nếu không có sự kiện cụ thể thì đặt heartbeat cố định theo nhịp hợp lý.
3. Mỗi vòng lặp thực hiện thay đổi nhỏ nhất mà bằng chứng biện minh, verify lại theo predicate, commit nếu tiến triển, và revert toàn bộ thay đổi không giúp ích. Không giữ lại những đoạn code kiểu "phòng hờ biết đâu có ích".
   Sắp xếp công việc theo **principle-sequence-verifiable-units**, kiểm chứng từng đơn vị trước khi làm bước tiếp theo thay vì dồn cuối.
4. Các phát hiện giữa chừng phục vụ mục tiêu thuộc phạm vi xử lý của bạn (skill hỏng, bug liên quan, verifier bị flake, lỗi tooling, follow-up bị bỏ sót). Tự xử lý qua `poteto-mode` và tách thành commit/branch riêng. Không đẩy việc đảo ngược được cho người dùng và không dừng lại hỏi. Chỉ dừng lại với hành động không thể đảo ngược, lựa chọn sản phẩm mà không thí nghiệm nào phân định được, hoặc ngõ cụt thực sự.
5. Ghi checkpoint từng vòng bằng skill **show-me-your-work** (mỗi dòng ghi rõ thay đổi gì và predicate có tiến triển không).
6. Chỉ dừng khi đạt predicate. Trạng thái chững lại (plateau) không phải điểm dừng -> đổi hướng tiếp cận để vượt qua. Nếu chạm ngõ cụt thật sự thì báo rõ thay vì quay vòng vô ích, tuyệt đối không nới lỏng predicate để tuyên bố thắng.

**Báo cáo:** điều kiện dừng, số vòng đã chạy, những gì đã land, những gì đã hủy, trạng thái cuối của predicate.
