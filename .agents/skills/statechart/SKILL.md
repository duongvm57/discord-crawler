---
name: statechart
description: "Kiểm tra một model TLA+ bằng TLC hoặc chứng minh Lean 4 và vẽ biểu đồ Mermaid. Báo cáo đường dẫn lỗi ngắn nhất cho TLA+, và lemma graph, proof tree, gaps, failing steps, native code và custom axioms cho Lean 4. Dùng cho /statechart."
disable-model-invocation: true
---

# Statechart

Trực quan hóa cách một hệ thống TLA+ chuyển trạng thái hoặc cấu trúc một chứng minh Lean 4 bằng ngôn ngữ dễ hiểu cho operator.

## Cách chạy

`scripts/statechart` chạy `scripts/statechart.ts` trên Node `>=22.18` (22.x) hoặc `>=23.6`, Bun `>=1.1.5`, hoặc Deno `>=2.0`. Trên Windows native chạy `node --disable-warning=ExperimentalWarning <skill dir>/scripts/statechart.ts`. Tham số đầu chọn chế độ TLA+ (`.tla`) hoặc Lean 4 (`.lean`). `--out DIR` phải là thư mục mới hoặc rỗng.

### Model TLA+

Làm việc trong thư mục scratch ngoài repo, viết spec TLA+ kèm config rồi chạy:

```sh
<skill dir>/scripts/statechart SPEC.tla [--config FILE] [--view FILE] [--out DIR]
```

Lần chạy TLA+ đầu tiên sẽ tự cài TLC và Java bằng `mise` (cần mạng). `--tactics` chỉ áp dụng cho `.lean`.

### Chứng minh Lean 4

Chạy trên file `.lean` ghim Lean `v4.34.1` hoặc file `.lean` độc lập không có `lean-toolchain`:

```sh
<skill dir>/scripts/statechart FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]
```

- `THEOREM` nhận tên khai báo đầy đủ hoặc hậu tố duy nhất; khai báo `unsafe` hoặc không phải theorem sẽ thoát với mã `2`.
- Trỏ `--out` ra thư mục scratch ngoài repo. Với Lake package, copy ra thư mục tạm trước để `.lake/` không bẩn working tree.
- `--view FILE` áp dụng nhãn dễ hiểu cho `lemmas.mmd` và `proof.mmd`; `--tactics` hiện raw tactic trong hộp của `proof.mmd`.

## Quy trình TLA+

- Viết mỗi quy tắc bất biến thành `INVARIANT`, không bao giờ làm yếu invariant để ép pass. Viết `Next` dưới dạng tuyển các action có tên rõ ràng. Với trạng thái kết thúc hợp lệ, thêm no-op end-state action vào `Next` để không vỡ `NoDeadlock`.
- Dùng module `--view FILE` xuất `state(vars)` (chuỗi phẳng, mảng phân cấp, hoặc object cho parallel regions) và `step(action, from, to)` bằng ngôn ngữ của operator. Giữ biểu đồ gọn (mục tiêu <= 20 mũi tên) bằng cách gộp trạng thái hành xử giống nhau nhưng luôn giữ nguyên mọi trạng thái lỗi và mọi dấu đánh dấu `breaks` / `mayBreak`. Khi ẩn bước phụ bằng `return null`, phải bảo đảm mọi trạng thái vẫn tới được từ start state và liệt kê các bước đã ẩn khi bàn giao.
- Đọc `report.md` và `tlc.out`: ngân sách vẽ toàn đồ thị là 500 trạng thái (vượt quá chỉ vẽ bug paths); các lượt rerun sau lỗi đầu dừng ở 100,000 trạng thái và liệt kê rule chưa kiểm tra dưới mục `Rules not checked`.

## Quy trình Lean 4

Một lần chạy tạo tối đa 4 file trong `--out`:
- `lemmas.mmd`: đồ thị phụ thuộc theorem (`flowchart TD`, tối đa 60 node, cạnh nét liền cho compiler auxiliaries, nét đứt `via def` cho định nghĩa người dùng, cạnh đậm chỉ đường unproven ngắn nhất).
- `proof.mmd`: cây chứng minh (`flowchart TD`, tối đa 40 block, trạng thái `Proven`, `Unproven gap (sorry)`, `Failing step`, `Open goal`, `Depends on unproven gap`).
- `report.md`: phán quyết audit, đường unproven ngắn nhất, toàn bộ danh sách axiom, hypotheses/goals/tactics và Lean diagnostics.
- `facts.json`: dữ liệu chuẩn hóa `format: 1` từ `scripts/lean/Extract.lean`.

Module `--view` trong Lean 4 chịu 3 luật soundness cưỡng chế bởi trình biên dịch: không bao giờ được ẩn target theorem, node có `sorry`/failing step, custom axiom, native computation hay lemma phụ thuộc chúng; không được đổi trust class; và khi ẩn lemma sạch phải nối cầu cạnh phụ thuộc bắc cầu giữ nguyên toàn bộ axioms.

- Exit `0`: chứng minh đóng, chỉ dùng tối đa `propext`, `Classical.choice`, `Quot.sound`.
- Exit `1`: có audit finding (`sorry`, failing step, open goal, `native_decide`/`Lean.ofReduceBool`, hoặc custom axiom).
- Exit `2`: lỗi tham số, `--view` vi phạm soundness, sai phiên bản Lean hoặc lỗi invariant nội bộ.
- Exit `130`/`143`: bị dừng bởi `SIGINT`/`SIGTERM`.

## Hiển thị & Bàn giao

Hiển thị `chart.mmd` (TLA+) hoặc `lemmas.mmd` (kèm `proof.mmd` tùy chọn cho Lean 4) trong khối `mermaid` (hoặc render ảnh theo `references/render.md` khi cần). Bàn giao kèm lệnh tái tạo vào thư mục `--out` mới, liệt kê từng bug path / unproven path và phạm vi bỏ sót. Khi model TLA+ mô tả mã nguồn thật, luôn replay từng bug path trên mã nguồn thật bằng test hoặc live repro; nếu bug không xảy ra trong code thật thì coi model đang sai cho tới khi chứng minh ngược lại.
