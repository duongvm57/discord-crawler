### Hillclimb

**Bạn sở hữu metric và tính toàn vẹn của thí nghiệm. Giám sát và review. Ủy quyền từng lượt thử cho worker qua Paseo.** Dùng cho bài toán tối ưu lặp liên tục một chỉ số đo được tới mục tiêu. Sửa một lần dùng Bug fix hoặc Perf issue.

Kỷ luật cốt lõi: một thay đổi, một phép đo, giữ lại hoặc revert. Không bao giờ chồng nhiều thay đổi chưa đo và không tuyên bố cải thiện chỉ bằng cách đọc code (**principle-prove-it-works**).

1. Nắm chắc workload và kiến trúc trước khi chọn metric. Trace đối tượng đích, nêu rõ các chiều workload thực tế ảnh hưởng kết quả (kích thước dữ liệu, lịch sử, state, concurrency) và chọn ca tái hiện đúng phàn nàn của người dùng. Nếu chưa tái hiện được, sửa repro trước khi hillclimb. Chốt 1 metric, chiều cải thiện, và stop predicate kết hợp ngưỡng mục tiêu với số lượt tối thiểu để tránh dừng sớm vì một lần đo may mắn.
2. Xây measurement harness, chứng minh độ nhạy rồi đóng băng nó (**principle-build-the-lever**). Chạy các workload đối lập để xác nhận harness phân tách được ca nặng và ca nhẹ. Rà harness bằng skill **benchmark-checklist** trước khi đóng băng, bắt buộc in ra error count và số đơn vị công việc thực sự đã xử lý. Khi đã đóng băng, 1 lệnh lặp lại phải cho ra metric ổn định (lấy median của N lần, không lấy 1 lần đơn lẻ). Ghi lại baseline metric và chạy xanh bộ regression gate trước mọi sửa đổi.
3. Mở nhật ký quyết định bằng skill **show-me-your-work** (`decision.tsv` gitignored, mỗi dòng gồm: id, hypothesis, change, before, after, delta, tests, verdict `kept`/`reverted`, note). Đọc lại trước mỗi lượt thử.
4. Mọi giả thuyết phải bám vào mô hình kiến trúc ở bước 1 và chỉ rõ cơ chế cụ thể. Với bài toán hiệu năng, sắp xếp giả thuyết theo thứ tự 7 nguyên lý hiệu năng ở bước 2 của `playbooks/perf-issue.md`.
5. Vòng lặp, mỗi lượt 1 giả thuyết:
   - Giao thay đổi cho một worker Paseo (profile theo `AGENTS.md`, scope hẹp). Giám sát và review diff thay vì tự gõ (**principle-guard-the-context-window**). Khi có nhiều giả thuyết độc lập, chạy song song mỗi worker một worktree (**principle-separate-before-serializing-shared-state**).
   - Đo trước và sau trên harness đã đóng băng và chạy regression gate.
   - Chỉ giữ lại khi metric cải thiện vượt ngưỡng nhiễu và regression gate vẫn xanh. Nếu không, revert toàn bộ.
   - Mỗi bản cải thiện được chấp nhận tạo 1 commit riêng (`git add <files>`, không dùng `-A`). Luôn ghi lại dòng kết quả vào log dù `kept` hay `reverted`.
   Mỗi vòng kết thúc bằng một lần kiểm chứng trước khi sang vòng kế tiếp (**principle-sequence-verifiable-units**). Nếu chạy không giám sát, mượn cơ chế heartbeat từ `playbooks/autonomous-run.md`.
6. Vượt qua plateau đầu tiên. Khi bị chững sau nhiều lần reject liên tiếp, đổi nhóm giả thuyết, kết hợp các ý tưởng gần đạt, đọc lại source hoặc thử cách tiếp cận triệt để hơn. Tính đúng đắn và sự đơn giản luôn xếp trên con số: revert bản thắng nhưng phá hành vi, giữ lại bản đơn giản hóa mà giữ nguyên metric (**principle-laziness-protocol**).
7. Dừng khi đạt predicate hoặc các ý tưởng còn lại không đáng chi phí. Không nới lỏng predicate; nếu kẹt thật thì báo rõ thay vì quay vòng.
8. Chạy **Opening a PR** (hoặc hoàn tất chuỗi commit đã chấp nhận trên branch local).

**Báo cáo:** metric và mục tiêu, baseline tới kết quả cuối kèm % delta, số vòng đã chạy (kept vs reverted), mỗi cải thiện giữ lại trên 1 dòng, đường dẫn `decision.tsv`, và ý tưởng tốt nhất nếu tiếp tục tối ưu.
