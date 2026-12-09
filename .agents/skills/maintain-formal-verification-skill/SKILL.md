---
name: maintain-formal-verification-skill
description: "Đồng bộ lại formal verification của dự án sau khi mã nguồn thay đổi: tìm các commit chạm vào vùng code đã kiểm chứng, cập nhật model/harness/properties theo code hiện tại, chạy lại và phân định rõ lỗi là drift hay bug thật. Dùng cho /maintain-formal-verification-skill."
disable-model-invocation: true
---

# Maintain a formal verification skill

Formal check chỉ chứng minh property của thứ nó mô tả. Khi code đổi mà model không đổi, check vẫn pass trên một đoạn code không còn tồn tại — đó là trạng thái nguy hiểm nhất vì trông giống như đã được chứng minh. Skill này đồng bộ lại các verify skill tạo bởi `/create-formal-verification-skill` sau khi có merge, refactor hoặc sửa đổi bỏ qua skill đó.

## Kết quả (Outcomes)

Chọn một kết quả cho từng check:
- **in sync:** không có thay đổi nào kể từ `sync commit` ảnh hưởng tới phần check mô tả, và check pass.
- **updated:** code đã đổi, verification đã được cập nhật đúng theo code mới, và check pass.
- **bug:** verification mô tả đúng code hiện tại nhưng code vi phạm property (đây là bug thật, không phải drift).
- **blocked:** không thể đồng bộ hoặc không chạy được (nêu rõ lý do).

## Phạm vi chỉnh sửa

Chỉ sửa phần verification (models, harnesses, property files và chính verify skill). Không sửa product code trừ khi người dùng yêu cầu. Khi property fail trên code hiện tại, tuyệt đối không làm yếu property/model để ép pass.

## Các bước

1. **Tìm các check:** tìm mọi project skill trong `.agents/skills/` chạy model checker, prover hoặc verifier, thu thập property, phạm vi code phủ, bounds, assumptions, lệnh chạy và `sync commit`. Nếu không có, dừng và trỏ sang `/create-formal-verification-skill`.
2. **Chạy nguyên trạng:** chạy mỗi check trước khi sửa gì và ghi kết quả (chưa kết luận drift hay bug ở bước này).
3. **Đọc mọi thay đổi tới code được phủ** từ `sync commit` tới HEAD (gồm cả hàm bị rename/di chuyển và code mới chạm chung state). Phân loại từng thay đổi: không ảnh hưởng / verification không còn khớp code / cam kết thay đổi có chủ đích (phải có bằng chứng trong test/doc/commit) / cam kết có nguy cơ bị phá vỡ (ứng viên bug).
4. **Cập nhật theo code, không cập nhật theo kết quả chạy:** sửa model/harness khớp từng bước nguyên tử của code trước khi chạy lại; chỉ đổi property khi có bằng chứng cam kết đổi có chủ đích.
5. **Chạy lại và đánh giá:**
   - **Pass:** cố tình phá code mới theo đúng hướng property bảo vệ để chứng minh check vẫn bắt được lỗi, sau đó hoàn tác.
   - **Fail:** replay từng bước counterexample trên code thật; nếu bước đó bất khả thi thì sửa model, nếu khả thi thì xác nhận là bug thật kèm commit gây lỗi, chuỗi bước và tác hại trong 1 câu.
6. **Cập nhật verify skill:** cập nhật phạm vi phủ, lệnh chạy, bounds, assumptions và `sync commit` (không đẩy `sync commit` với check bị `blocked`), rồi chạy thử lại 1 lần theo đúng hướng dẫn trong skill.

## Báo cáo

Với từng check, báo rõ: outcome và các commit đã đọc, nội dung cập nhật và lý do, kết quả rerun kèm bước thử phá lỗi, từng bug thật (counterexample, tác hại, commit gây ra), và phần code mới chưa được phủ. Nói rõ đâu là drift và đâu là bug; tách commit cập nhật verification riêng khỏi mọi bản sửa product code.
