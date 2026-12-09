---
name: interrogate
description: "Dùng cho 'interrogate', 'adversarial review', 'challenge this', 'stress test this code', 'find blind spots'. Các reviewer đối kháng tìm cách phá vỡ thay đổi hoặc thiết kế, và chỉ những finding chứng minh được bằng lần chạy thật mới được giữ lại."
disable-model-invocation: true
---

# Interrogate (bản Paseo)

Các reviewer đối kháng (adversaries) tìm cách làm vỡ một thay đổi hoặc thiết kế. Một finding chỉ tồn tại khi có bằng chứng từ một lần chạy thật. Chỉ báo cáo findings, không tự ý sửa code sản phẩm.

## Frame

Phạm vi là phần người dùng chỉ định; nếu không nêu thì lấy diff của branch hiện tại so với base branch (`main`), bao gồm cả working tree. Diễn đạt lại intent bằng skill **in-your-own-words** từ tin nhắn người dùng, commit và mô tả thay đổi. Chỉ hỏi người dùng khi intent thực sự mù mờ.

## Fan out

Áp dụng Phase A (bước 3 và 4) và Phase B của skill **arena** qua Paseo (`create_workspace` tạo worktree cô lập + `create_agent` fresh-context với profile từ `AGENTS.md`), điều chỉnh như sau:
- Sao chép cả thay đổi chưa commit vào từng worktree thử nghiệm nếu cần.
- Giao cho mỗi adversary phạm vi, intent và brief sau:

> Hãy tìm cách phá vỡ thay đổi này. Chứng minh từng finding bằng một lần chạy trên code thật (failing test, repro script, hoặc output lệnh chứng tỏ hành vi sai). Với thiết kế hoặc plan, chạy prototype hoặc probe trên mã nguồn hiện tại. Giữ mọi script repro trong worktree riêng của bạn. Báo cáo từng finding gồm: tiêu đề, lệnh chính xác đã chạy, output in ra, và output mà intent yêu cầu. Loại bỏ mọi thứ bạn chưa chạy thử (bao gồm góp ý style, đặt tên, cấu trúc thuần cảm tính hoặc rủi ro giả định tương lai). Không tìm thấy lỗi là một kết quả hợp lệ.

## Verify

Kiểm chứng lại từng finding theo Phase F của **arena** bằng cách tự chạy lại đúng lệnh đó. Chỉ giữ finding khi output thực sự cho thấy lỗi và lỗi đó phá vỡ intent. Loại bỏ phần còn lại. Gộp các finding có chung root cause.

Bỏ qua Phase C, D và E của arena: các adversary tìm ra các lỗi khác nhau nên tổng hợp giữ mọi finding đã được xác minh.

## Đầu ra

- **Intent:** bản diễn đạt lại mục tiêu.
- **Findings:** mỗi finding đã xác minh kèm lệnh, output, cách nó phá intent, và adversary nào tìm ra (ghi "không có finding được xác minh" nếu không còn mục nào).
- **Dropped:** với mỗi adversary, số finding bị loại và lý do.
