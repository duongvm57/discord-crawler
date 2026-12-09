---
name: principle-guard-the-context-window
description: "Áp dụng khi context bắt đầu đầy do output dài, file lớn, đọc lặp hoặc fan-out. Đẩy khối lượng xử lý lớn cho worker; chỉ giữ tóm tắt ở luồng chính, không dán raw payloads."
disable-model-invocation: true
---

# Guard the Context Window

**Lý do:** Tràn context window làm suy giảm chất lượng suy luận, sinh lỗi nén (compression artifacts) và làm chậm hoặc đứng tiến độ.

**Cách áp dụng:**
- **Giới hạn kích thước từng phase và scope.** Giới hạn số file mỗi phase, đặt ngân sách lượt xử lý, và đẩy việc đọc/parse dữ liệu cồng kềnh sang worker độc lập.
