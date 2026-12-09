---
name: swarm
description: "Fan out N worker chạy song song qua Paseo, thu gom kết quả và trả về một báo cáo hợp nhất. Dùng cho /swarm, 'swarm this', hoặc parallel coverage, races, gauntlets và exploration."
disable-model-invocation: true
---

# Swarm (bản Paseo)

## Bắt đầu

Mở danh sách theo dõi (`update_steps`) với 1 mục cho mỗi phase trước khi khởi chạy:

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. Phát biểu rõ done predicate và artifact hoặc báo cáo mà swarm phải trả về.
2. Chọn hình dạng chạy: chia mảnh độc lập (partition into slices), chạy đua N worker trên cùng brief (race), hoặc kết hợp cả hai. Với race hoặc dạng kết hợp, khai báo trước luật chọn (`first pass`, `rank all`, hoặc `best-of`) trước khi spawn.
3. Lấy profile worker từ Paseo `list_profiles` và quy định trong `AGENTS.md` (ở repo này dùng profile `SWE-2.1`). Nếu chạy model race, ghi rõ profile của từng nhánh ngay từ đầu.
4. Cấp cho mỗi worker vùng ghi độc lập khi có thao tác ghi (mỗi worker một Git worktree riêng qua Paseo `create_workspace` với `isolation: "worktree"`). Khi worker thực hiện verify hoặc đo trên commit, mỗi brief phải nêu đích danh commit SHA (và phương pháp đo nếu là benchmark) để worker ghi lại trong kết quả.

## Phase B: Fan out

Spawn toàn bộ N worker trong cùng một đợt qua Paseo `create_agent` (`notifyOnFinish: true`), dòng đầu tiên của `initialPrompt` luôn trỏ tới `poteto-mode/worker.md`. Với worker cần xuất phát từ branch cụ thể, tạo worktree từ đúng `baseBranch` đó.

Mỗi brief phải tự đủ thông tin: goal, scope, đúng slice hoặc nhánh race, cách verify và format báo cáo (`PASS`, `ISSUES`, hoặc `BLOCKED` kèm bằng chứng). Worker phát hiện lỗi báo `ISSUES` và liệt kê mọi lỗi chứng minh được, không dừng ở lỗi đầu tiên.

Sau khi spawn, kết thúc lượt để Paseo tự thông báo khi các worker xong (không poll vòng lặp). Nếu một worker hỏng/dropout, tiếp tục với N-1 và ghi nhận rõ.

## Phase C: Aggregate

Đọc kết quả trả về (và `get_agent_status` / `get_agent_activity` khi cần). Loại bỏ kết quả không ghi rõ commit SHA hoặc phương pháp đã yêu cầu và respawn worker đó tối đa 1 lần; lần 2 vẫn thiếu thì ghi nhận một gap (gap không tính là pass). Với coverage, mọi slice bắt buộc đều phải có kết quả; với race, áp dụng đúng luật chọn đã chốt ở Phase A. Không dán nguyên văn log thô dài của worker.

## Phase D: Report

Trả về một báo cáo tổng hợp duy nhất gồm bảng kết quả, tóm tắt từng issue trên 1 dòng, các gap hoặc dropout, và luật chọn race (nếu có).
