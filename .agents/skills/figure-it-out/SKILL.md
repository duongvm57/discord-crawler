---
name: figure-it-out
description: "Thiết kế một playbook có thể kiểm toán khi không có playbook hẹp hơn phù hợp: migration lớn, thay đổi nhiều phần tham vọng, hoặc công việc người dùng review sau khi quay lại. Dùng cho /figure-it-out hoặc 'figure it out'."
disable-model-invocation: true
---

# Figure it out

Khi task không khớp playbook có sẵn, hãy thiết kế một playbook riêng. Đầu ra trước khi viết code chính là workflow: chuỗi phase có độ chặt (rigor) tương xứng với rủi ro, chạy theo phương pháp khoa học và để lại nhật ký quyết định để người dùng kiểm toán được.

## Bắt đầu

Mở danh sách theo dõi (`update_steps`) với mục đầu tiên là đọc phần Principles của skill **poteto-mode**, sau đó thêm các phase dưới đây.

## Phase A: Frame

Nắm chắc thực địa rồi mới chốt. Không bắt đầu chạy cho tới khi phát biểu được:

- Định nghĩa hoàn thành dưới dạng falsifiable predicate (**principle-prove-it-works**).
- Phạm vi định lượng: số đơn vị công việc ước lượng, công sức và các blocker đã thấy.
- Mức độ chặt (rigor level), nghiêng về phía chặt: quyết định một chiều và blast radius lớn cần nhiều gate; bước đảo ngược được rủi ro thấp cần ít hơn. Rigor nằm ở gate và artifact, không nằm ở câu "cố gắng kỹ hơn".

Trình bày framing và tradeoffs trước khi bắt đầu một phiên chạy dài. Công việc đảo ngược được tiến hành luôn (**principle-never-block-on-the-human**), nhưng phiên chạy nhiều giờ cần một checkpoint rõ.

## Phase B: Thiết kế workflow

Tách thành các đơn vị nguyên tử có thể land độc lập. Xếp phần bất định rủi ro cao nhất lên trước. Scaffold và verification harness đi trước features (**principle-foundational-thinking**).

- Dựng verification harness trước khi sửa code và chụp baseline trước thay đổi để kiểm tra đọc được theo dạng "giá trị cũ vs giá trị mới".
- Với quyết định kiến trúc khó đảo ngược, chạy **architect** (hoặc **arena**). Bỏ qua với công việc cơ học đã rõ hình dạng (**principle-laziness-protocol**).
- Quyết định phần nào fan-out: chỉ chạy song song dọc theo ranh giới tách biệt, mỗi worker Paseo một Git worktree riêng (**principle-separate-before-serializing-shared-state**).
- Ghi rõ danh sách các phase ra để người dùng review, rồi thêm từng bước cụ thể vào danh sách theo dõi giữa Phase C và Phase D.

## Phase C: Chạy vòng lặp

Mỗi đơn vị là một thí nghiệm: nêu giả thuyết, thực hiện thay đổi nhỏ nhất, đo theo predicate trên artifact thật, giữ lại nếu tiến triển và revert nếu không (**principle-sequence-verifiable-units**).

- Verify bằng cách kiểm tra trực tiếp artifact, không tin self-report. Khi kết quả pass quá dễ dàng, nghi ngờ phương pháp quan sát trước khi tin hệ thống.
- Ghép mỗi phần việc ủy quyền cho worker với một vòng review/judge độc lập. Nếu worker lách gate, siết lại contract; nếu bản thân gate sai, sửa gate ở một thay đổi riêng.
- Phán quyết chỉ có `VERIFIED`, `NOT VERIFIED` hoặc `INCONCLUSIVE`. `INCONCLUSIVE` không phải là pass.

## Phase D: Giữ nhật ký kiểm toán

Ghi nhật ký chạy bằng skill **show-me-your-work** (mỗi bước hoàn tất ghi 1 dòng ngay lúc đó). Commit file log nếu quy mô công việc đòi hỏi reviewer cần lần vết.

## Phase E: Verify tổng thể và bàn giao

Kiểm tra toàn bộ kết quả theo predicate Phase A trên sản phẩm thật, không chỉ trên harness. Mã hóa các lỗi nhắc lại nhiều lần thành gate, lint, check hoặc script (**principle-encode-lessons-in-structure**).

**Báo cáo:** playbook đã thiết kế, mức rigor và lý do, đường dẫn decision trail, phần đã verify theo predicate và phần còn mở.
