---
name: maintain-verification-skill
description: "Quét định kỳ để giữ project verification skill và feature map luôn trung thực với ứng dụng: đọc source song song theo từng feature, chạy live một lượt qua mọi feature và cập nhật các sửa đổi đã chứng minh. Dùng cho /maintain-verification-skill."
disable-model-invocation: true
---

# Maintain a verification skill

Feature map bắt đầu cũ ngay khi ứng dụng thay đổi. Skill này duy trì các verification skill được tạo bởi `/create-verification-skill` trong `.agents/skills/verify-*/`. Đơn vị kiểm soát là từng feature: đối chiếu từ mã nguồn và chạy live mọi feature.

## Kết quả (Outcomes)

Chọn một kết quả và nêu rõ:
- **clean:** mọi feature đã được kiểm tra từ source và chạy live, không có gì cần sửa.
- **changed:** 1 commit/PR duy nhất sửa các phần doc, harness hoặc map đã được chứng minh sai.
- **blocked:** không thể hoàn thành coverage hoặc không thể ship bản sửa an toàn (nêu rõ blocker).

## Phạm vi chỉnh sửa

Chỉ sửa trong thư mục của verification skill (`SKILL.md`, `features/`, và các script harness do nó sở hữu). Tuyệt đối không sửa product code trong lượt chạy này: nếu app không còn hoạt động như map mô tả, đó là doc drift (sửa map) hoặc product regression (báo cáo, không che giấu bằng cách sửa doc).

## Các bước

0. **Xác định target:** tìm skill dạng `.agents/skills/verify-*/` có mục launch/drive và feature map. Nếu không có, dừng và trỏ sang `/create-verification-skill`.
1. **Kiểm tra chỉ mục (Index hygiene):** đọc `features/README.md` và đối chiếu với các file cùng thư mục; sửa mục thiếu, thừa, trùng hoặc link chết.
2. **Đợt đọc source (Source wave):** chạy song song các worker read-only qua Paseo (mỗi feature 1 worker, không sửa file, không chạy app) để tóm tắt feature hoạt động thế nào từ source, chỉ ra drift nghi ngờ kèm trích dẫn, và trả về 1 công thức chạy live gọn.
3. **Đối chiếu (Reconcile):** gộp các công thức chồng lấn, kiểm tra lại drift được nêu, và quét các thay đổi gần đây xem có tính năng mới nào chưa nằm trong map không (phải có đường dẫn source cụ thể).
4. **Chạy live (Live pass):** bắt buộc chạy ngay cả khi source trông sạch. Giữ 3 invariant xuyên suốt:
   - (1) Luôn chạy `doctor` trước lần drive đầu, trên mỗi phiên mới và sau mỗi lần drive lỗi; nếu state treo dù process sống thì reset/relaunch.
   - (2) Bằng chứng đã thu phải sống sót sau mọi bước cleanup và được xác minh tại đúng đường dẫn khai báo.
   - (3) Dọn sạch mọi rác/tiến trình sinh ra bởi mỗi lần drive lỗi để không rò rỉ tài nguyên; cleanup cuối cùng chạy sau lần re-proof cuối cùng.
   Tính năng không chạm tới được chỉ ghi `verified-unreachable` khi nêu đúng prerequisite bị thiếu (auth, OS, trạng thái ngoài) và đường đi đã thử.
5. **Phân loại (Triage):** mô tả sai -> sửa doc drift; app chạy đúng nhưng harness không lái được -> sửa harness và chạy live kiểm chứng lại; app thực sự lỗi -> ghi nhận là product gap cho người dùng, không sửa vào nhánh này.
6. **Hoàn tất:** nếu `changed`, rà lại mọi file đã sửa rồi commit/báo cáo; nếu `clean` hoặc `blocked`, không tạo nhánh sửa và báo cáo trung thực mức độ coverage.
