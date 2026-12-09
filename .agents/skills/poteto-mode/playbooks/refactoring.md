### Refactoring

**Bạn sở hữu contract. Cấu trúc thay đổi, hành vi giữ nguyên.** Tách biệt rõ với **Feature** (thêm hành vi mới) và **Bug fix** (sửa lỗi hành vi).

Nếu lúc dọn dẹp phát hiện thiếu tính năng hoặc gặp bug thật, tách riêng ra và ship phần đổi cấu trúc trước dựa trên contract đã ghim. Nếu cần redesign thì gọi tên rõ và chuyển sang **Feature**. Công việc cấu trúc quy mô lớn xuyên nhiều phần chuyển sang **figure-it-out**.

1. Ghim behavior contract trước. Lần theo subsystem bị ảnh hưởng rồi viết characterization test, snapshot hoặc equivalence harness khóa chặt hành vi hiện tại trước khi dịch chuyển cấu trúc. Typecheck và lint không phải là pin hành vi.
2. Gọi tên cấu trúc còn thiếu theo **principle-model-the-domain**. Code đơn giản, rõ ràng và cục bộ thì giữ nguyên. Việc đổi cấu trúc phải xóa bớt nhánh rẽ hoặc loại bỏ invalid states, không thêm indirection thừa.
3. Chốt target shape: module layout, types và call graph sẽ trông thế nào nếu xây từ đầu (**principle-foundational-thinking**, **principle-redesign-from-first-principles**). Nếu vượt ranh giới hàm/module, chạy **architect** trước khi chuyển.
4. Xóa trước khi thêm: dọn dead code, gộp wrapper chỉ có 1 caller, bỏ validator dư thừa và xóa tham chiếu mồ côi trước khi đưa cấu trúc mới vào (**principle-subtract-before-you-add**, **principle-laziness-protocol**). Revert mọi đoạn dọn dẹp đoán mò kiểu "biết đâu có ích".
5. Di chuyển theo từng bước nhỏ bảo toàn hành vi, giữ pin luôn xanh. Khi đổi API nội bộ, di chuyển toàn bộ caller và xóa API cũ trong cùng một đợt (**principle-migrate-callers-then-delete-legacy-apis**), không để compatibility shim hay chạy song song hai đường cũ/mới. Kiểm tra kỹ các chuỗi, prose và back-reference khi rename. Ủy quyền phần sửa cơ học cho worker Paseo (theo profile `AGENTS.md`, scope file rõ ràng).
6. Chứng minh hành vi không đổi trên artifact thật, không dừng ở "biên dịch được" (**principle-prove-it-works**). Với refactor lớn, chạy equivalence check so sánh output cũ với output mới hoặc smoke run trên bề mặt thật.
7. Xác nhận thay đổi đáng giữ lại bằng thước đo giảm reader load (**principle-minimize-reader-load**). Nếu diff không làm giảm độ khó đọc ở đâu cả, revert.
8. Sắp xếp thành các commit nhỏ có thứ tự theo **principle-sequence-verifiable-units** (commit xóa phần thừa -> commit đổi cấu trúc -> commit dọn dẹp). Chạy **Opening a PR**.

**Báo cáo:** cấu trúc đã thay đổi, pin hành vi đã dùng, bằng chứng equivalence, mức giảm reader load, phần đã ship và phần đã revert. Không có hành vi mới.
