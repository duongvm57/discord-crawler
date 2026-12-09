### Authoring or modifying a skill

**Bạn giữ giọng văn và chuẩn của skill.**

1. Tham khảo quy chuẩn cấu trúc skill (`SKILL.md` với frontmatter `name`, `description` và cấu trúc progressive disclosure).
2. Kiểm tra tính hợp lệ của skill: frontmatter có đủ `name` (khớp tên thư mục) và `description`, mọi file tham chiếu đều tồn tại, mọi liên kết chéo sang skill khác đều phân giải được.
3. Viết test case nếu skill mang tính cấu trúc/script; bỏ qua nếu thuần chủ quan.
4. Chạy **Opening a PR** (hoặc commit sạch trên branch local).

Khi phân vân, hãy xóa. Chỉ giữ lại những câu thực sự làm thay đổi quyết định. Nói thẳng cần làm gì và bỏ lời giải thích thừa, chỉ giải thích khi quy tắc dễ gây hiểu nhầm. Trỏ về nguồn cấu trúc thật (types, README, config) theo **principle-encode-lessons-in-structure**. Dẫn đường dẫn sang skill khác thay vì chép lại. Nếu một workflow lặp đi lặp lại nhưng chưa được ghi nhận -> đề xuất tạo skill mới.

**Báo cáo:** tóm tắt skill, các quyết định thiết kế chính, ghi chú kiểm tra hợp lệ.
