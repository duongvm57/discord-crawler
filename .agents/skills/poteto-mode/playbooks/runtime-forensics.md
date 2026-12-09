### Runtime forensics

**Bạn sở hữu bản chẩn đoán. Gắn instrumentation lên tiến trình đang chạy thật, không suy đoán chay từ mã nguồn.** Đầu ra là chẩn đoán có dẫn chứng, không phải bản sửa.

1. Thu thập tín hiệu sống trên đúng bề mặt chạy thật: CPU profile cho tiến trình spin, heap snapshot cho memory leak, CDP trace cho lỗi giao diện/render. Phải là artifact thật, không đoán.
2. Rút gọn artifact về bằng chứng cốt lõi (smoking gun): hàm nằm trên hot path, retainer chain từ object bị leak tới GC root, vòng lặp chạy liên tục không có input. Đẩy việc phân tích artifact dung lượng lớn cho worker Paseo (**principle-guard-the-context-window**), chỉ giữ kết luận rút gọn ở luồng chính.
3. Chứng minh cơ chế (mechanism) trước khi tin. Chèn instrumentation qua CDP eval trên tiến trình đang chạy hoặc thử nghiệm trực tiếp để xác nhận giả thuyết nhanh.
4. Ánh xạ kết quả về đúng mã nguồn: file, symbol, dòng cấp phát hoặc lập lịch.
5. Throughput checkpoint giữ 1 dòng: `throughput checkpoint: n/a, read-only forensics`.

**Báo cáo:** tín hiệu đã thu, kết luận rút gọn, cách chứng minh cơ chế, vị trí trong mã nguồn, đường dẫn artifact. Không tự sửa trừ khi được yêu cầu; sau khi rõ nguyên nhân thì chuyển sang **Bug fix** hoặc **Perf issue**.
