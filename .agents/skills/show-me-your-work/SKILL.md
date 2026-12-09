---
name: show-me-your-work
description: "Giữ nhật ký quyết định có thể kiểm toán cho công việc dài hoặc chạy nền: một file TSV mỗi dòng là một quyết định (what, why, evidence, result). Mặc định giữ local; commit khi reviewer cần lần vết để tin kết quả. Dùng cho /show-me-your-work."
disable-model-invocation: true
---

# Show me your work (bản Paseo)

Giữ duy nhất một file log chuẩn (canonical log).

## Định dạng

Một file TSV duy nhất, mỗi dòng một quyết định. Mỗi ô nằm gọn trên 1 dòng; cột `evidence` chỉ chứa đường dẫn/tham chiếu, không viết đoạn văn.

Sao chép dòng header từ `references/decision-log-template.tsv` để khởi tạo. Các cột:

- **ts:** ISO8601 timestamp.
- **phase:** tên phase hoặc workstream.
- **decision:** quyết định đã chọn hoặc việc đã làm, 1 dòng.
- **why:** lý do bằng ngôn ngữ dễ hiểu, không gắn nhãn sáo rỗng.
- **evidence:** con trỏ chứng minh (`commit SHA`, `file:line`, đường dẫn artifact/trace/screenshot). Không viết đoạn văn.
- **result:** kết quả hoặc trạng thái predicate (`tests green`, `reverted`, `pixel-diff 0`, `INCONCLUSIVE`, `open`).

## Cách ghi một dòng

Viết như kể cho đồng đội nghe việc mình vừa làm (áp dụng **unslop**). Dùng script `scripts/log.sh <logfile> <phase> <decision> <why> <evidence> <result>` để tự gắn `ts`, tạo header lần đầu, loại tab/newline lạc và thoát ký tự đầu ô `=`, `+`, `-`, `@`.

Chỉ ghi các điểm quyết định và checkpoint (chọn ngã rẽ, xong một đơn vị kèm kết quả verify, pivot/revert kèm trigger, blocker, sửa gate; với vòng lặp thì 1 dòng mỗi vòng). Bỏ qua thao tác vụn vặt hiển nhiên.

Khi một phiên mới hoặc agent thay thế tiếp nối log đã có dòng trước đó, dòng đầu tiên ghi phase `start` (nêu khoảng `ts` của phần trước và ID phiên hiện tại ở cột `evidence`). Chỉ dùng phase `start` cho mục đích này.

## Vị trí lưu

Mặc định giữ local (không commit) tại `decisions.tsv` hoặc `.audit/<task-slug>.tsv`. Chỉ commit khi công việc đủ lớn để reviewer cần xem toàn bộ vết quyết định.

## Quy tắc

- **Append-only:** quyết định sai được ghi đè bằng một dòng mới bổ sung sau, tuyệt đối không sửa hay xóa lịch sử cũ.
- Ưu tiên bằng chứng sinh bởi script có thể chạy lại (**principle-encode-lessons-in-structure**).

## Kiểm toán log đối chiếu với lịch sử phiên

Trước khi bàn giao, đối chiếu các dòng do phiên này ghi với lịch sử hoạt động thực tế (Paseo `get_agent_activity` và transcript workspace hiện tại):
- Mọi dòng phải khớp một quyết định hoặc hành động có thật.
- Mọi `evidence` phải trỏ tới thứ tồn tại và chứng minh đúng tuyên bố.
- Mọi ngã rẽ, pivot hoặc hướng bị hủy mà chưa được ghi phải bổ sung thêm dòng mới.

Sửa log bằng cách thêm dòng thay thế (supersede), không xóa hay sửa dòng cũ.

## Review độc lập nhật ký quyết định

Trước khi bàn giao công việc lớn, spawn một reviewer read-only fresh-context qua Paseo để rà log + lịch sử chạy nhằm gắn cờ: quyết định thiếu bằng chứng, bước verify bị bỏ qua hoặc tự nhận không có proof, lựa chọn rủi ro (làm sớm, phình scope, che triệu chứng), và khoảng trống người dùng dễ bỏ sót.

Kết thúc báo cáo bằng mục **Attention** ghi rõ agent/profile đã review (`reviewed by <profile/agent>`) và danh sách các cờ (hoặc `No flags`).
