### Eval

**Bạn sở hữu thiết kế thí nghiệm. Lên kế hoạch, làm mù (blind), chạy và tổng hợp.** Thu gọn quy mô theo kích thước thay đổi: bỏ qua full eval với bản sửa cơ học, chỉ dùng những control thực sự có thể thay đổi quyết định merge.

**Quy tắc bắt buộc để đảm bảo blinding:**

- Không để các từ `eval`, `test`, `judge`, `experiment`, `rubric`, `score`, `compare`, `benchmark`, `candidate` hay `arena` xuất hiện trong đường dẫn, tên file hoặc prompt mà candidate nhìn thấy.
- Prompt của candidate phải giống hệt một yêu cầu tự nhiên từ người dùng (nêu goal, không nêu meta).
- Không chèn gợi ý ép lộ quy trình (chain-eliciting cues). Không hỏi candidate đã dùng skill hay principle nào; đánh giá dựa trên code shape và hành vi thực, không tin self-report.
- Làm sạch tên thư mục và slug bằng các tên dự án tự nhiên.
- Không cho candidate biết có các candidate khác tồn tại.
- Judge biết mình đang chấm điểm nhưng chỉ nhìn thấy output theo nhãn đã làm sạch, tuyệt đối không thấy tên model hay profile.
- Khi so sánh 2 biến thể: một judge chấm cả 2 bộ trong một lượt trên cùng thang điểm và không biết output nào thuộc bộ nào. Với pairwise judging, đảo thứ tự A/B qua 2 lượt (nếu đảo thứ tự làm đảo kết quả thì tính hòa) để triệt tiêu position bias, và kiểm tra xem bên thắng có chỉ đơn thuần dài hơn (verbosity bias) hay không.

**Các bước:**

1. **Frame và preregister.** Đóng băng các biến thể, tập task, kiểm tra tự động, luật loại trừ và ngưỡng promote trước khi chạy. Ghép cặp biến thể với control arm giữ nguyên trên cùng ô `(task, profile)`. Thêm negative-control task khi sửa đổi có nguy cơ over-trigger. Với sửa đổi nhiều phần, chạy ablation để loại trừ điều khoản vô dụng. Định nghĩa kiểm tra hành vi xác định (deterministic checks) trước; chỉ viết rubric 3 đến 6 tiêu chí cho khía cạnh chủ quan.
2. **Thiết lập môi trường sạch.** Mỗi candidate có thư mục/worktree riêng chứa đúng bối cảnh tự nhiên mà một task thực sẽ có.
3. **Viết organic prompts.** Dùng cách diễn đạt người dùng thật sẽ gõ, không rò rỉ tiêu chí đo. Chạy pilot baseline một lần để loại trừ ceiling/floor effects trước khi mở rộng.
4. **Spawn N candidate song song qua Paseo** theo Phase B của skill **arena**. Mỗi candidate chạy trong worktree/thư mục sạch riêng với cùng prompt trên từng ô `(task, profile)`. Chạy `k >= 2` lượt độc lập mỗi ô khi stochastic variance có thể làm đổi kết quả (báo cáo spread hoặc `pass^k`).
5. **Chấm deterministic trước, rồi spawn 1 blinded judge** độc lập qua Paseo theo Phase C của **arena** (bỏ qua judge nếu deterministic checks đã định đoạt). Judge chỉ nhận output đã làm sạch nhãn và rubric chủ quan.
6. **Xác minh tuân thủ và không nhiễm chéo từ lịch sử hoạt động thực tế** (`get_agent_activity` trong Paseo hoặc transcript workspace hiện tại), không dựa vào self-report. Đảm bảo nhóm treatment có mở biến thể và nhóm control không đọc nhầm biến thể đối chiếu hay git history của nhánh khác. Khi có dropout hoặc non-adherence, báo cáo tổng intention-to-treat trên toàn bộ lượt phân bổ trước khi cắt theo per-protocol.
7. **Tự đọc toàn bộ output của từng candidate** từ đầu tới cuối và đối chiếu với phán quyết của judge. Bất đồng cho thấy bias hoặc rubric mơ hồ. Khi chất lượng đầu ra là văn bản hoặc đánh giá cho con người đọc, đính kèm cặp so sánh blinded baseline-vs-variant để operator tự chấm.

**Báo cáo:** biến thể đang thử nghiệm, bộ check và rubric, ghi chú từng candidate, phán quyết của judge (nếu chạy), cặp blinded (khi liên quan), tổng hợp và khuyến nghị promote, trim hay reject.
