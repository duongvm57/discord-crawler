---
name: blast-radius
description: "Tìm mọi điểm ngoài diff mà một thay đổi có thể làm vỡ trước khi ship, và chứng minh điểm an toàn cốt lõi bằng cách chạy code thật thay vì chỉ viết phân tích. Dùng cho 'blast radius of X', 'what could this break', hoặc review một diff nhỏ chưa yên tâm."
disable-model-invocation: true
---

# Blast radius

Tìm xem một thay đổi có thể làm vỡ chỗ nào khác trước khi ship. Đi cặp với `how` (code làm gì) và `why` (vì sao viết vậy): `blast-radius` trả lời nó làm hỏng gì ở nơi khác.

Liệt kê caller không phải là xong vì grep làm việc đó trong 1 giây. Nhiệm vụ thật là tìm những chỗ vỡ mà grep không thấy.

## Đừng tin bài phân tích do chính mình viết

Một bài viết blast-radius nghe có lý nhưng không chạy kiểm chứng là vô giá trị. Tìm 1 đến 2 sự thật sống còn quyết định tính an toàn của thay đổi và chứng minh chúng bằng cách chạy code thật.

### Thang đo mức độ chắc chắn

Với mỗi sự thật quyết định tính an toàn, đẩy xuống bậc thấp nhất có thể với chi phí hợp lý và ghi rõ bạn dừng ở bậc nào:

1. Bạn chỉ nói miệng (vô giá trị nếu đứng một mình).
2. Bạn chỉ ra đúng dòng (`file:line` hoặc source của thư viện).
3. Bạn lần theo từng bước ca lỗi và chứng minh luồng thực thi không đi tới đó.
4. Bạn chạy thật một script hoặc test gọi vào code thật và sẽ fail rõ ràng nếu bạn sai.
5. Bạn reproduce trực tiếp trong ứng dụng đang chạy.

Bậc 4 thường chỉ cần một script nhỏ import đúng thư viện dự án dùng và gọi thẳng hàm đang lo ngại.

## Các bước

1. Đọc kỹ thay đổi: diff, các symbol thêm/sửa/xóa và hành vi khác đi kể cả phần diff không nói thẳng.
2. Tìm **một sự thật cốt lõi giúp thay đổi an toàn** (ví dụ "hàm này chỉ xóa cache entry đã hết hạn"). Nếu sự thật đó đứng vững, phần lớn ca rủi ro tự động được giải tỏa.
3. Nhìn vượt qua giới hạn của grep: đọc mã nguồn thư viện đang gọi, kiểm tra version ghim và patch cục bộ, kiểm tra thứ tự thực thi (microtask, teardown, cleanup), và những thứ tìm kiếm symbol không thấy (schema JSON trả về, cột DB, wire format, file checkpoint, feature flag, caller cách 3 bước).
4. Đánh giá trung thực từng rủi ro: xác suất xảy ra và mức thiệt hại thực tế. Tách riêng rủi ro đã xác nhận và các nhánh đã kiểm tra là an toàn. Luôn dẫn `file:line` có thật, tuyệt đối không bịa caller hay API.
5. Chứng minh sự thật cốt lõi bằng cách viết và chạy script/test trên code thật, dán kết quả chạy thực.
6. Với thay đổi lớn hoặc lan rộng, chạy qua **arena** để nhiều luồng độc lập cùng soi bug.

## Cấu trúc báo cáo

- **Thay đổi làm gì:** cả phần hiển nhiên lẫn phần ẩn.
- **Sự thật cốt lõi giúp nó an toàn:** phát biểu rõ, ghi bậc kiểm chứng đạt được và đính kèm bằng chứng (hoặc ghi rõ `unproven`).
- **Rủi ro:** cách nó vỡ, `file:line`, xác suất/mức nghiêm trọng, cách kiểm tra, bằng chứng cho rủi ro lớn.
- **Đã loại trừ (Cleared):** những gì đã kiểm tra và lý do an toàn.
- **Trước khi merge:** test hoặc repro rẻ nhất bắt được bug thật, kèm script bạn vừa viết.

Áp dụng **unslop** cho văn bản trả về và bỏ thông tin nhạy cảm trước khi chia sẻ.
