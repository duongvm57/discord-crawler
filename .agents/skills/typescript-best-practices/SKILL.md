---
name: typescript-best-practices
description: Thực hành chuẩn cho TypeScript. Dùng khi đọc hoặc chỉnh sửa bất kỳ file .ts hoặc .tsx nào.
paths: ["**/*.ts", "**/*.tsx"]
disable-model-invocation: true
---

# TypeScript best practices

Luôn áp dụng skill **principle-type-system-discipline** trước tiên.

| Quy tắc | Tóm tắt |
|---|---|
| Discriminated unions | Mô hình hóa các biến thể bằng trường literal discriminant (như `kind`) để không biểu diễn được impossible states; tránh các object toàn optional field rời rạc. |
| Branded types | Gắn brand cho primitive bằng `& { readonly __brand: "X" }` để tránh truyền nhầm (ví dụ ID khác loại). Validate 1 lần ở boundary qua type guard kiểm chứng thật (`input is GuildId`), không ép bằng `as`. |
| Constructive modeling | Thiết kế cấu trúc sao cho giá trị bất hợp lệ không thể khởi tạo (`[T, ...T[]]` cho mảng không rỗng, `start` + `duration` cho khoảng) thay vì chỉ kiểm tra runtime. |
| Simplest total type | Giữ `T[]` khi mọi thao tác trên nó đều total; chỉ nâng lên `NonEmpty<T>` ở nơi kiểu lỏng buộc phải dùng `!`, cast hoặc throw "should never happen". |
| `unknown` thay cho `any` | Mọi dữ liệu bên ngoài đi vào đều có kiểu `unknown`. |
| Schemas trước guards | Nếu dự án có thư viện runtime schema (như Zod), dùng schema và suy diễn type (`z.infer`) thay vì viết tay type guard cho từng property. |
| Không dùng `as` cast bừa bãi | Mỗi phép `as` là một nguy cơ crash runtime; chỉ thu hẹp kiểu sau khi đã validate. |
| Thứ tự ưu tiên narrowing | Discriminant `switch` > toán tử `in` > `typeof`/`instanceof` > user-defined type guard > `as`. |
| Type guards trung thực | Type guard (`isX`, `hasX`) phải thực sự kiểm tra đúng điều kiện nó cam kết; guard nói dối còn tệ hơn `as`. |
| Exhaustiveness | Đặt `const _exhaustive: never = x;` ở nhánh mặc định để trình biên dịch báo lỗi ngay khi thêm variant mới. |
| `satisfies` thay cho `as` | Kiểm tra khớp kiểu mà không làm mất literal types. |
| Boundary validation | Parse dữ liệu ngay tại system boundary thành domain type có tên; `Record<string, unknown>` dừng lại ở bước parse, bên trong tin vào types (**principle-boundary-discipline**). |
| Schema-derived types | Dùng `Pick`/`Omit`/`Parameters`/`ReturnType`/`Awaited`/`typeof` trước khi khai báo thêm interface trùng lặp. |
| Object args | Truyền object cho hàm nhiều tham số để tự giải thích thứ tự; bỏ qua trên hot path (parser, tokenizer, per-frame render). |
| Real tests | Không mock thứ có thể chạy thật; ưu tiên test primitives thật của runtime/framework, chỉ mock thứ không chạy được ở local. |
| Structured telemetry | Dùng structured logger đủ ngữ cảnh để debug từ ID; không để `console.log` rác trong code sản phẩm (và tuyệt đối không log secrets/tokens). |

Ví dụ chi tiết: `references/patterns.md`.
