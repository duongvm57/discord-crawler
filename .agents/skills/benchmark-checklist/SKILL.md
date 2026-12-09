---
name: benchmark-checklist
description: "Kiểm định phép đo hiệu năng (limiter, tuning, giới hạn vật lý, errors, repeatability, mức độ liên quan và công việc có thực sự chạy không) trước khi báo cáo hoặc hành động. Dùng khi chạy benchmark hoặc báo cáo speedup/regression."
disable-model-invocation: true
---

# Benchmark checklist

Dùng skill này mỗi khi bạn tạo ra một con số hiệu năng (so sánh trước/sau của một thay đổi, báo cáo regression, harness của hillclimb, hoặc so sánh thư viện/cấu hình). Trả lời từng câu hỏi bằng bằng chứng từ lần chạy thực, không đoán từ code.

Nếu người dùng chỉ hỏi con số ước lượng nhanh (ballpark), 1 lần chạy là đủ nhưng vẫn phải kiểm tra câu 4 và câu 7, và ghi rõ đó là 1 lần chạy. So sánh để chọn phương án tuyệt đối không được làm kiểu ballpark.

## Trước khi chạy đo

- Viết sẵn câu tuyên bố dự kiến sẽ báo cáo (ví dụ "export nhanh hơn 30% ở p50 trên tập 60k dòng"). 7 câu hỏi dưới đây dùng để thử thách đúng câu đó.
- Đọc kỹ script đo: nó bấm giờ đoạn nào, đếm gì và bỏ qua gì.
- Kiểm tra load máy (`uptime`) và số core (`nproc`). Nếu máy đang bận và không dừng tiến trình khác được, chạy xen kẽ A/B để cả hai chịu cùng mức nhiễu và ghi rõ trong báo cáo.

## 7 câu hỏi kiểm định

1. **Why not double? (Tìm limiter)** Chỉ ra nhân tố giới hạn. Profile ở một lượt chạy riêng (không dùng lượt đó làm số báo cáo vì profiler làm chậm chương trình). Dùng `top`/`pidstat`, runtime profiler (`node --cpu-prof`, `py-spy`, `perf`), I/O wait, `strace -c` rồi ánh xạ hot spot về mã nguồn. Kiểm tra cả load generator kẻo chính nó bão hòa trước.
2. **Was it tuned?** Chạy mọi phía đúng cấu hình production (release build, production flags/env, batching, connection pool, trạng thái cache ấm/lạnh tương ứng). Nếu một bên chạy mặc định chưa tune, bạn đang so cấu hình chứ không phải so implementation. Tune lại rồi đo lại trước khi chọn bên thắng.
3. **Did it break limits?** Kiểm tra phép tính vật lý: so bytes/s với băng thông đĩa/mạng, ops/s * chi phí mỗi op với số core, và thời gian tiết kiệm với tổng thời gian phần được sửa chiếm dụng (xóa phần chiếm 10% thời gian chỉ làm nhanh tối đa ~11%). Vượt giới hạn vật lý nghĩa là phép đo đang dính cache, no-op hoặc bug.
4. **Did it error?** Đếm số lỗi và response thất bại, đồng thời kiểm tra đầu ra đúng chứ không chỉ có mặt. Response từ chối thường rất nhanh còn timeout/retry thì chậm. Nếu script chưa đếm lỗi, bổ sung ngay.
5. **Does it reproduce?** Chạy mỗi bên ít nhất 5 lần xen kẽ (A, B, A, B...) để warmup, lazy init, cache và drift không thiên vị bên nào. Báo cáo median và range. Chênh lệch nhỏ hơn biên độ dao động giữa các lần chạy nghĩa là không có khác biệt đo được.
6. **Does it matter?** Đặt kết quả microbenchmark cạnh đường chạy end-to-end mà người dùng thực sự chờ với kích thước dữ liệu và concurrency thực tế. Một helper chiếm 1% thời gian request dù tối ưu vô hạn cũng chỉ làm request nhanh hơn tối đa 1%.
7. **Did it even happen?** Xác nhận công việc thực sự chạy bên trong đoạn bấm giờ (request tới server, dữ liệu đã ghi, byte đã đọc, kết quả thực sự được dùng). Lazy code (generator không iterate, promise quên `await`, giá trị bị JIT bỏ qua) tạo ra số đo ảo cho công việc chưa từng chạy.

## Báo cáo

- Mở đầu bằng phán quyết: nhanh hơn, chậm hơn, không có khác biệt đo được, hoặc inconclusive.
- Đưa con số kèm đơn vị, số lần chạy, range và limiter (ví dụ: `p50 41 ms -> 33 ms, median 7 runs/side, range 32-35 ms, giới hạn bởi JSON parse trên 1 core`).
- Kết luận `inconclusive` nếu tuyên bố có chênh lệch nhưng không nêu được limiter, một bên chưa được tune, hoặc chưa kiểm tra được câu 4 và câu 7.
- Trong báo cáo/PR chỉ giữ 1 con số chính; đẩy bảng số liệu chi tiết và bằng chứng limiter vào file riêng.
