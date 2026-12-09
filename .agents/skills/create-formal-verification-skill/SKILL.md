---
name: create-formal-verification-skill
description: "Tạo một project-local skill để kiểm chứng hình thức (formal verification) phần code có chi phí lỗi cao nhất mà test thông thường khó chạm tới (concurrency, retries, state machines, parsers, unsafe code). Dùng cho /create-formal-verification-skill, 'model-check this race', 'prove this invariant'."
disable-model-invocation: true
---

# Create a formal verification skill

Test chỉ kiểm tra các trường hợp người viết nghĩ ra. Formal verification kiểm tra mọi trường hợp trong một phạm vi xác định (mọi thứ tự bước trong model, mọi input tới ngưỡng bound, hoặc mọi input). Skill này tìm phần quan trọng nhất trong repo, kiểm chứng một property của nó, và để lại một project-local skill trong `.agents/skills/` để agent tiếp theo tự kiểm tra mọi thay đổi đụng vào vùng đó.

## Chọn target từ mã nguồn

Trả lời từ codebase, chỉ hỏi người dùng thứ không thể quan sát. Target tốt là một cam kết quan trọng của code mà khi vỡ sẽ gây hại lớn cho người dùng và unit test hiếm khi chạm tới. Chọn target có tác động lớn nhất, không phải cái dễ kiểm chứng nhất.

## Để câu hỏi chọn công cụ

Chọn công cụ giải đáp câu hỏi với chi phí thấp nhất (model checker, proof assistant, SMT-backed verifier, hoặc property-based/generated testing nếu ngôn ngữ không có verifier trực tiếp):
- Thứ tự sự kiện/concurrency/retry -> thường hợp model checker (mặc định TLA+ cho mọi ngôn ngữ).
- Hành vi trực tiếp trên code cho mọi input (memory safety, overflow, data-structure invariant) -> code-level verifier.
- Property phải đúng ở mọi kích thước không bị chặn bởi bound -> proof assistant (như Lean 4).

Ưu tiên công cụ dễ cài và chạy lại trong repo, giải thích rõ lý do chọn.

## Tiêu chuẩn chất lượng

- **Trung thực với mã nguồn:** mọi thành phần trong model/proof ánh xạ tới code cụ thể reviewer mở xem được; một bước nguyên tử trong model tương ứng đúng một bước nguyên tử trong code; dùng đúng tên từ repo.
- **Chứng minh được khả năng fail:** chứng minh property thực sự fail trên một bản sửa lỗi giả lập (bỏ check hoặc đảo thứ tự bước).
- **Findings giữ nguyên là findings:** nếu code hiện tại vi phạm property, báo cáo kèm counterexample bằng ngôn ngữ của code, không làm yếu property để cố cho pass và không tự sửa product code nếu chưa được yêu cầu.
- **Trung thực về phạm vi:** ghi rõ những gì được kiểm chứng, bounds, assumptions và phần nằm ngoài phạm vi.
- **Dễ đọc không cần biết ngôn ngữ kiểm chứng:** diễn đạt property và hậu quả bằng một câu rõ ràng; trình bày counterexample thành chuỗi bước ngắn.
- **Rẻ để chạy lại:** một lệnh duy nhất, phiên bản công cụ cố định, thời gian chạy đủ ngắn.
- **Gắn đồng bộ với commit:** ghi rõ các file/hàm được phủ và `sync commit` lần cuối xác nhận khớp mã nguồn.

## Tạo verify skill

Tạo skill trong `.agents/skills/verify-<area>/SKILL.md` có đầy đủ YAML frontmatter (`name`, `description`) để agent đọc lạnh giữa chừng biết thay đổi có chạm vùng đã kiểm chứng không, chạy check thế nào, phân biệt bug thật với lỗi modeling ra sao và cập nhật `sync commit` khi nào.

Nếu dùng TLA+, hướng dẫn agent tiếp theo đọc kết quả bằng skill [`/statechart`](../statechart/SKILL.md) (trỏ theo tên, không copy cứng đường dẫn/option nội bộ).

## Chứng minh trước khi bàn giao

Chạy theo đúng skill vừa tạo trên một thay đổi nháp cố tình phá property trong code thật để xác nhận check bắt được lỗi, sau đó hoàn tác thay đổi nháp và xác nhận check trở lại trạng thái ban đầu. Một verify skill chưa từng chạy thử chỉ là bản nháp.

## Bàn giao

Báo cáo: phần đã kiểm chứng, công cụ đã chọn và lý do, bounds, kết quả kiểm tra, cách chạy lại, phần chưa phủ, và trỏ tới `/maintain-formal-verification-skill` để bảo trì sau này.
