### Perf issue

**Bạn sở hữu câu chuyện đo đạc. Lên kế hoạch, review, xác minh số liệu.** Mọi bản sửa phải gắn với phép đo thực, không đọc code rồi đoán thay cho việc đo.

1. Thu thập baseline trace trên đúng bề mặt chạy thật. Kiểm định baseline và từng số liệu sau đó bằng skill **benchmark-checklist**.
2. Trace mã nguồn để neo các giả thuyết. Không tuyên bố chạm trần hiệu năng khi chưa chạy thử.
   Thử 7 nguyên lý tối ưu hiệu năng theo thứ tự rẻ nhất trước:
   1. Đừng làm nữa (bỏ hẳn công việc mà không ai dùng kết quả thay vì tối ưu cho nó rẻ hơn).
   2. Làm, nhưng đừng làm lại (cache/memoize hợp lý).
   3. Làm ít hơn.
   4. Làm muộn hơn (defer/lazy).
   5. Làm lúc người dùng không chờ.
   6. Làm đồng thời (concurrency).
   7. Làm rẻ hơn (thuật toán/cấu trúc dữ liệu nhẹ hơn).

   Nếu nguyên lý ở trên đã đạt mục tiêu thì dừng ngay.
3. Lên kế hoạch sửa từ trace. Nếu thay đổi vượt ranh giới hàm/module, dùng **architect** trước. Ủy quyền viết code cho worker Paseo (theo profile `AGENTS.md`). Review diff. Thu thập trace sau khi sửa.
   Áp dụng **principle-sequence-verifiable-units**, kiểm chứng từng lượt thử trước khi sang lượt kế tiếp.
4. Phân tích và so sánh artifact trước và sau (ví dụ JSON sang sqlite, diff). Kết quả "inconclusive" hoặc đo sai bề mặt không được tính là pass.
5. Trích dẫn số liệu đo trong mô tả PR hoặc báo cáo handback.
6. Chạy **Opening a PR**.

Nếu cần cải thiện lặp nhiều vòng theo một metric thay vì sửa một lần, dùng playbook **Hillclimb** (`playbooks/hillclimb.md`).

**Báo cáo:** số baseline, số sau sửa, delta, đường dẫn artifact.
