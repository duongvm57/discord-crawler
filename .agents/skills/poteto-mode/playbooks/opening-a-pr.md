### Opening a PR (hoặc hoàn tất branch local)

Được gọi ở cuối các playbook triển khai code.

Làm việc trên một Git worktree tách từ trunk (`main`), không trộn thay đổi ngoài scope. Rebase thành các commit nhỏ, gọn, có thể land độc lập. Trước khi commit, tự rà diff bỏ code/comment thừa và chạy skill **no-comments** + **typescript-best-practices** (nếu là code TypeScript).

Tiêu đề: `type(scope): subject`, nêu tên symbol thực nếu thay đổi xoay quanh symbol đó. Nội dung tóm tắt dưới 40 dòng gồm đúng các mục `##` theo thứ tự (bỏ mục trống): `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (chỉ nêu phương án đã loại bỏ mà reviewer có thể thắc mắc), `## Blast Radius`, `## Verification`.

- **Khi repo có remote:** xếp chồng follow-up theo base branch và mở PR ở trạng thái sẵn sàng review (`gh pr create` không có `--draft`). Mở PR không tự động bắt đầu babysit.
- **Khi repo làm việc local (không có remote):** đảm bảo working tree sạch trên branch worktree, giữ commit SHA cố định để fresh-context reviewer kiểm tra, và trả nguyên văn khối tóm tắt dưới 40 dòng trên trong báo cáo handback cho Lead.
