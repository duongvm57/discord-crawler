---
name: no-prose
description: "Kiểm toán văn bản hướng dẫn agent (AGENTS.md, skills, docs), thay các quy tắc cưỡng chế được bằng code, types, lints và tests, rồi cắt tỉa phần văn bản còn lại bằng blinded ablation. Dùng cho /no-prose."
disable-model-invocation: true
---

# No prose

Kiểm toán các văn bản hướng dẫn agent trong phạm vi: thay mọi quy tắc có thể kiểm tra tự động bằng code, types, lints hoặc tests, và chỉ giữ phần prose chứng minh được giá trị qua blinded ablation.

Phạm vi mặc định là thư mục gốc của repository, hoặc các thư mục/file do caller chỉ định.

## 1. Kiểm kê và phân loại

Liệt kê mọi file văn bản hướng dẫn agent trong phạm vi (`AGENTS.md`, `.agents/skills/**`, các file architecture/spec docs). Khi kiểm toán nhiều file, ghi nhận dung lượng byte của từng file và tổng byte trước/sau khi sửa. Phân loại từng câu khẳng định thành 3 nhóm: lặp lại code/types, có thể cưỡng chế bằng máy (mechanically enforceable), hoặc phán đoán không thể mã hóa (irreducible judgment call).

## 2. Cưỡng chế bằng cấu trúc trước rồi xóa dead prose

Áp dụng **principle-encode-lessons-in-structure** trước khi chạy ablation:

1. Xóa các câu chỉ lặp lại code, types, package scripts hoặc quy tắc mà linter/compiler đã bắt sẵn.
2. Chuyển các quy tắc cưỡng chế được thành types, typed APIs, lint (có thông báo lỗi chỉ rõ cách thay thế) hoặc tests. Chứng minh check mới fail trên vi phạm thật rồi xóa hẳn đoạn prose tương ứng. Không để prose trùng lặp đứng cạnh check.
3. Không xóa quy tắc vận hành, runtime hoặc bảo mật chỉ dựa trên phác thảo chưa triển khai; giữ nguyên cho tới khi code cưỡng chế thực sự tồn tại và pass verify.
4. Thu gọn file gốc luôn nạp (`AGENTS.md`) xuống chỉ còn các quy tắc cốt lõi mà công cụ tĩnh không bắt được; đẩy các quy tắc theo ngữ cảnh vào on-demand skills.

Nếu sau bước 2 không còn prose dư hoặc chỉ còn 1 file ngắn toàn guardrail vận hành cần thiết, dừng tại đây và báo cáo gọn.

## 3. Chạy blinded ablation eval cho phần prose còn lại

Tuân thủ [Eval playbook](../poteto-mode/playbooks/eval.md) của **poteto-mode** về blinding và chấm điểm:

1. Chọn 1 đến 2 task đại diện thật trong repo có rubric khách quan và bộ probe tests tự động.
2. Chốt trước luật cắt tỉa (prune rule), ví dụ: bỏ bộ văn bản dài hơn trừ khi median vượt bộ ngắn hơn tối thiểu 2 điểm mà không gây regression trên probe tests.
3. Chạy 3 lượt độc lập trên mỗi điều kiện (Condition A: đủ hướng dẫn & skills hiện tại; Condition B: chỉ hướng dẫn domain; Condition C: tối giản, không skills/docs phụ) bằng các worker Paseo cô lập trên các commit sạch chỉ khác nhau ở phần văn bản thử nghiệm.
4. Kiểm toán lịch sử thực thi (`get_agent_activity`) để phân biệt file agent thực sự đọc với file chỉ có trong prompt, và phát hiện mọi rò rỉ đọc chéo nhánh/lịch sử.
5. Chấm điểm trên diff và artifact đã làm mù (bỏ tên branch, commit SHA, ghi chú agent) bằng automated probe tests kèm judge độc lập.

## 4. Báo cáo, cắt tỉa đúng luật và mã hóa lỗi

1. Báo cáo bảng điểm qua Condition A, B, C (median, spread, tỷ lệ pass probe, kích thước byte trước/sau).
2. Liệt kê các doc/skill chưa từng được mở, các lỗi rò rỉ/blinding và các điểm prose giúp ích hay gây hại.
3. Xóa mọi doc, rule hoặc skill không đạt prune rule đã đăng ký trước.
4. Chuyển mọi failure mode lặp lại qua các lượt chạy thành test, type hoặc lint thay vì viết thêm prose.
