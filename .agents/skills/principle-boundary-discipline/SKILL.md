---
name: principle-boundary-discipline
description: "Áp dụng khi viết validation, error handling hoặc framework adapters. Tập trung các guard tại system boundaries (CLI, config, network, external APIs); tin vào internal types và giữ business logic trong pure functions."
disable-model-invocation: true
---

# Boundary Discipline

Validate, thu hẹp kiểu (type narrowing) và xử lý lỗi ngay tại điểm dữ liệu đi qua system boundary (CLI args, config files, external APIs, network). Bên trong hệ thống, hãy tin vào types: không re-validate thừa và không kiểm tra nil/null lặp lại vô ích. Parse dữ liệu thô thành domain types ngay ở biên và giữ transport/framework types ra khỏi public surface. Business logic nằm trong pure functions không phụ thuộc framework; lớp shell gọi chúng phải thật mỏng.

Hai câu hỏi kiểm tra: dữ liệu này có đang đi qua system boundary ngay tại đây không? Nếu không, validation là dư thừa. Đoạn này có thể tách thành pure function để lớp shell chỉ việc gọi không? Nếu có, tách ra.
