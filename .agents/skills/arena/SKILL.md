---
name: arena
description: "Spawn N candidate chạy song song qua Paseo cho cùng một bài toán, chọn bản nền (base) tốt nhất và ghép (graft) phần mạnh của các bản còn lại vào. Dùng cho /arena, 'arena this', hoặc khi làm một lần duy nhất dễ khóa cứng thiết kế sai."
disable-model-invocation: true
---

# Arena (bản Paseo)

Mở danh sách theo dõi (`update_steps`) gồm từng phase (`Frame`, `Fan out`, `Cross-judge`, `Pick`, `Graft`, `Verify`) trước khi khởi chạy.

## Phase A: Frame

Mọi candidate nhận cùng một prompt, nên prompt chính là contract.

1. Xác định rõ artifact mà mỗi candidate phải tạo ra.
2. Xây dựng rubric gồm 3 đến 6 tiêu chí chấm điểm cụ thể cho đúng task này. Rubric chỉ dùng cho bước chấm ở Phase D; các candidate chỉ nhìn thấy task.
3. Chọn các runner từ danh sách profile của Paseo (`list_profiles`) và quy định trong `AGENTS.md`. Khi cần đa dạng thiết kế có thể chọn nhiều profile khác nhau; nếu repo ghim một profile cố định (như `SWE-2.1`) thì chạy N candidate độc lập trên profile đó với hướng tiếp cận tách biệt. Giữ tối thiểu 2 runner.
4. Cấp cho mỗi candidate một vị trí ghi riêng (mỗi candidate một Git worktree qua Paseo `create_workspace` với `isolation: "worktree"`, hoặc `/tmp/arena-<slug>/candidate-<n>/`), theo **principle-separate-before-serializing-shared-state**.

## Phase B: Fan out

Spawn toàn bộ N worker trong cùng một đợt qua Paseo `create_agent` (`notifyOnFinish: true`), dòng đầu tiên của kickoff luôn trỏ tới `poteto-mode/worker.md`. Mỗi worker nhận: goal, đường dẫn tài liệu nền, vùng ghi riêng, yêu cầu tạo artifact kèm giải thích ngắn các phương án đã cân nhắc và lý do loại bỏ.

Nếu một candidate không ra kết quả, tiếp tục với N-1 và ghi nhận dropout.

## Phase C: Cross-judge

Sau khi tất cả candidate ở Phase B hoàn tất, spawn một judge chỉ đọc (fresh-context `create_agent`, cấm sửa file) bằng một profile khác nếu có sẵn hoặc một phiên độc lập hoàn toàn. Judge chấm từng candidate theo nhãn đường dẫn (không lộ nguồn gốc) trên từng tiêu chí rubric và đề xuất bản nền.

## Phase D: Pick a base

Tự đọc toàn bộ từng candidate từ đầu tới cuối trước khi chọn. Chấm từng tiêu chí trong rubric thay vì cảm tính tổng thể, rồi đối chiếu với cross-judge ở Phase C. Đồng thuận xác nhận lựa chọn; bất đồng cho thấy có bias hoặc rubric mơ hồ -> đọc kỹ lý do hai bên trước khi chốt.

Chọn bản nền mà người bảo trì tương lai dễ mở rộng nhất mà không phá invariant. Nếu ngang nhau, chọn bản có boundary gọn hơn hoặc API nhỏ hơn theo **principle-laziness-protocol**.

## Phase E: Graft

Duyệt lại các candidate thua để tìm 1 đến 2 điểm thực sự mạnh đáng lấy. Tự tích hợp thủ công vào bản nền theo **principle-redesign-from-first-principles** để toàn bộ giữ chung một mô hình tư duy, không copy-paste cơ học.

Nếu các candidate hội tụ về cùng một thiết kế -> đồng thuận mạnh, ship thẳng không cần graft. Nếu phân kỳ quá mạnh -> Phase A chưa đủ chặt, cần frame lại và chạy lại thay vì lấy trung bình.

## Phase F: Verify

Kiểm chứng artifact tổng hợp trên thực tế như mọi đầu ra khác theo **principle-prove-it-works**. Nếu phát hiện lỗi mà arena bỏ sót, quay lại Phase A hoặc Phase E, không che đậy.

## Đầu ra

Một artifact tổng hợp kèm ghi chú ngắn: bản nền đã chọn và lý do, phán quyết của cross-judge, từng phần graft và nguồn của nó, những gì bị loại và lý do, mức độ hội tụ hoặc dropout, và kết quả verify.
