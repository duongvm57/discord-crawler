---
name: principle-type-system-discipline
description: "Áp dụng khi thiết kế types, review function signature hoặc viết code trong ngôn ngữ static typing. Làm cho illegal states không thể biểu diễn được, brand các semantic primitives, parse external data tại boundaries, xử lý exhaustively các variants, suy diễn type từ authoritative schemas."
disable-model-invocation: true
---

# Type System Discipline

Để trình biên dịch tự từ chối các trạng thái bất khả thi, primitive truyền nhầm nghĩa và variant bị bỏ sót.

- **Brand semantic primitives.** Nếu hai tham số có cùng kiểu nguyên thủy nhưng mang ý nghĩa khác nhau (ví dụ `GuildId` và `ChannelId`), tách kiểu riêng cho từng cái và validate một lần lúc khởi tạo.
- **External data là untyped cho tới khi được parse.** JSON, RPC payloads, CLI args, config, biến môi trường và dữ liệu DB phải đi qua hàm parse tại boundary để trả về typed model.
- **Derive types từ authoritative schemas.** Khi đã có schema làm nguồn chuẩn, suy diễn type từ schema đó thay vì viết tay một bản song song.

Với cú pháp TypeScript cụ thể, xem skill **typescript-best-practices**.
