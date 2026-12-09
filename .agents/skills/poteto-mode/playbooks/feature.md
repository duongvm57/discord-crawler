### Feature

**Bạn sở hữu thiết kế. Lên kế hoạch, review, verify.** Ủy quyền triển khai code cho worker qua Paseo. Giữ vai trò điều phối.

1. Lần theo subsystem bị ảnh hưởng.
2. Dùng **architect** để chốt cấu trúc (data shape, ranh giới module, signature).
3. Viết throughput checkpoint dưới dạng 4 mục todo. Nếu một chiều thực sự không áp dụng (chỉ 1 file, không fan-out), vẫn giữ mục đó với `n/a: <lý do>` thay vì bỏ qua:
   - **Blocking first steps.** Các bước chặn buộc phải xong trước khi fan-out.
   - **Independent workstreams.** Các file, service hoặc layer tách biệt chạy song song; phần ghi chung chạy tuần tự.
   - **Shared mutable state.** Mặc định tách target ghi (theo **principle-separate-before-serializing-shared-state**); chỉ serialize khi đó là invariant thực sự.
   - **Smallest safe decomposition.** Nếu 1 worker là tốt nhất, nêu rõ lý do.
4. Ủy quyền viết code cho worker Paseo (theo profile chốt trong `AGENTS.md`, mỗi worker một Git worktree riêng qua `create_workspace`) với scope cụ thể: danh sách đường dẫn file, data shape và cấu trúc tổ chức theo **principle-model-the-domain** (state machine thay cho nhiều boolean rời rạc, table/registry thay cho nhánh rẽ dài, typed model thay cho giả định lặp lại), và tiêu chí nghiệm thu. Khi bài toán cho phép nhiều thiết kế hợp lệ (error handling, abstraction layer, cấu trúc test), dùng **arena** để so sánh phương án. Bước ủy quyền là bắt buộc (không dùng Laziness Protocol để tự viết thay, vì lợi ích chính là tách biệt giữa người viết và người review). Sửa đổi gọn có mục tiêu, commit theo từng mốc rõ ràng.
5. Verify trên đúng bề mặt chạy thật. Kết quả "inconclusive" hoặc verify sai bề mặt không phải là pass.
6. Sắp xếp lại thành các commit nhỏ có thứ tự theo **principle-sequence-verifiable-units**, kiểm chứng từng đơn vị trước khi sang đơn vị kế tiếp.
7. Nếu thiết kế còn tranh cãi hoặc có rủi ro cao, chạy **interrogate** (hoặc fresh-context review) trước khi merge.
8. Chạy **Opening a PR** (hoặc hoàn tất quy trình review và merge local vào `main`).

Công việc gắn chặt với nhau (một tính năng đơn lẻ, một migration) giao cho một owner duy nhất kèm checkpoint inline. Fan-out ở tầng Lead dành cho các slice tạo ra artifact độc lập hoặc ranh giới file hoàn toàn tách biệt. Cập nhật checkpoint ở ranh giới mỗi phase. Ưu tiên spawn worker fresh-context thay vì nối interrupt dây chuyền.

**Báo cáo:** những gì đã xây dựng, lựa chọn đã chốt và lý do, throughput checkpoint, các quyết định còn mở. Dùng bảng khi so sánh các phương án thiết kế.
