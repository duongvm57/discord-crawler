### Visual parity

**Bạn sở hữu độ tương đương chính xác tới từng pixel. Baseline là đặc tả (spec), tuyệt đối không đụng vào baseline.** Tương đương được chứng minh bằng image diff, không nhìn bằng mắt thường.

1. Thiết lập baseline trước mọi bước migration: dựng visual regression harness chụp ảnh component hiện tại qua đầy đủ các trạng thái (cộng với bản đích khi đối chiếu 2 bản cài đặt). Không có baseline thì không tuyên bố parity. Đây là điều kiện chặn bắt buộc.
2. Điều khoản chống đi đường tắt: không sửa harness, không chỉnh baseline, không bẻ cấu trúc component chỉ để qua diff. Nếu baseline có vẻ sai, dừng lại hỏi thay vì tự sửa.
3. Di chuyển từng component một. Chạy song song qua các Git worktree tách biệt, mỗi owner một component (**principle-separate-before-serializing-shared-state**). Các shared primitives phải di chuyển trước ở phase chặn.
4. Verify từng component với baseline bằng image diff trên đúng bề mặt chạy thật (qua Paseo browser MCP hoặc script chụp ảnh). Diff khác 0 là fail -> điều tra pixel delta và lặp sửa tới khi diff bằng 0.
5. Chạy **Opening a PR** theo từng component hoặc từng batch an toàn.

**Báo cáo:** các component đã di chuyển, kết quả image diff của từng cái, vị trí baseline harness, và phần còn lại.
