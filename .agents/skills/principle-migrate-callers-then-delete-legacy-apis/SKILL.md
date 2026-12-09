---
name: principle-migrate-callers-then-delete-legacy-apis
description: "Áp dụng khi giới thiệu internal API mới lúc vẫn còn caller cũ. Di chuyển toàn bộ caller và xóa API cũ trong cùng một đợt thay vì giữ các compatibility layer."
disable-model-invocation: true
---

# Migrate Callers Then Delete Legacy APIs

- Cập nhật toàn bộ test để assert theo contract mới và xóa các test chỉ bảo vệ chi tiết nội bộ trước khi refactor.

**Khi nào áp dụng:**
- Không có người dùng bên ngoài phụ thuộc vào backward compatibility.
- Dự án có thể tiếp nhận breaking changes đồng bộ trong nội bộ.
- API mới là một phần của đợt đơn giản hóa hoặc refactor.
