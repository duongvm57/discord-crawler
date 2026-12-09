### Trace forensics

**Bạn sở hữu bản chẩn đoán từ artifact có sẵn.**

Khác với **Runtime forensics** (gắn instrumentation lên tiến trình đang chạy), ở đây bản capture đã tồn tại sẵn. Artifact là bộ dữ liệu cố định: đọc và phân tích nó, không chạy lại. Dùng công cụ phổ thông phù hợp: parser cho `cpuprofile` / `.json.gz`, trình đọc text cho `spindump`, công cụ heap cho `heapsnapshot`.

1. Nhận diện định dạng và nạp bằng công cụ đúng. Đẩy việc parse artifact lớn cho worker Paseo (**principle-guard-the-context-window**) và chỉ giữ kết luận rút gọn ở luồng chính.
2. Chuyển artifact thô sang dạng truy vấn được (ví dụ đổ trace hoặc heap snapshot vào sqlite, mỗi dòng là một sample/frame/node) trước khi đọc.
3. Thu hẹp tới nguyên nhân: truy vấn các frame tốn nhiều thời gian nhất và lần theo call tree tới hot path; với memory leak thì lần theo retainer chain tới GC root; với spindump thì tìm thread bị kẹt on-CPU hoặc blocked và lý do chờ.
4. Ánh xạ về mã nguồn: file, symbol và số dòng thông qua symbol của chính artifact. Một frame chưa có source mapping chưa phải là chẩn đoán hoàn chỉnh; giải mã symbol hoặc nói thẳng artifact không chứa thông tin đó.
5. Nếu có cặp capture trước/sau, diff cả hai để xác nhận. Nếu không, đánh dấu kết luận là giả thuyết mạnh nhất mà artifact hỗ trợ chứ chưa phải nguyên nhân đã xác nhận.
6. Trả lại chẩn đoán có trích dẫn, không sửa code trừ khi được yêu cầu. Chuyển sang **Bug fix** hoặc **Perf issue** khi đã rõ nguyên nhân. Throughput checkpoint giữ 1 dòng: `throughput checkpoint: n/a, read-only forensics`.

**Báo cáo:** artifact và định dạng, kết luận rút gọn, vị trí mã nguồn, đường dẫn artifact, và có cặp capture đối chứng hay không.
