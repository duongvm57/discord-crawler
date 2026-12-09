---
name: principle-model-the-domain
description: "Áp dụng khi viết stateful logic, hoặc khi code rẽ nhánh nhiều hay lặp lại giả định về data shape qua nhiều file."
disable-model-invocation: true
---

# Model the Domain

Mã hóa domain bằng cấu trúc dữ liệu thay vì rải điều kiện if/else khắp nơi. Cấu trúc đúng sẽ làm invalid states không biểu diễn được và tự động xóa bỏ nhiều nhánh rẽ.

Dùng state machine thay cho nhiều boolean hoặc phase check rời rạc; dùng typed model thay cho tham số lỏng lẻo; dùng map, registry hoặc discriminated union thay cho branching trải dài nhiều file; dùng reducer thay cho mutation tùy tiện; và dùng index, queue hoặc normalized collection khi access pattern đòi hỏi.

Không ép dùng khi không cần. Giữ code đơn giản khi shape đã rõ ràng, cục bộ và ít phình to; luôn cảnh giác với abstraction thêm indirection mà không xóa bớt nhánh rẽ hay invalid states.

Dấu hiệu bạn đã bỏ qua nguyên tắc này: mỗi tính năng mới lại nối thêm một nhánh vào chuỗi if/else, hoặc thêm một boolean thứ hai phải luôn đồng bộ với boolean thứ nhất.
