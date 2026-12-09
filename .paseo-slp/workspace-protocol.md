---
version: '1'
owner: 'duongvm (Human)'
applies_to: 'discord-crawler (local repository)'
last_reviewed: '2026-12-09'
routing_intent: 'pinned'
peer_profile: 'SWE-2.1 (devin/swe-2-1-medium, mode=bypass, thinking=high, auto_accept=true)'
---

# Workspace Protocol (SLP)

Quy tắc điều phối team cho repository `discord-crawler`, áp dụng mô hình **SLP (Supervisor – Lead – Peer)** ở mức gọn nhẹ cho repo local — giữ nguyên kỷ luật tách biệt thẩm quyền đánh giá, contract trước khi code và fresh-context review, không mang hạ tầng plugin/desk/ledger nặng vào repo.

---

## 1. Vai trò & Ranh giới thẩm quyền

| Vai trò | Ai đảm nhận | Sở hữu | Tuyệt đối không |
|---|---|---|---|
| **Human** | Chủ repo (`duongvm`) | Mục tiêu, duyệt contract/trade-off quan trọng, smoke-test trên Discord thật, **final acceptance** | — |
| **Lead** | Agent điều phối (session chính) | Framing mục tiêu, giữ source of truth (`.paseo-slp/workspace-protocol.md`, `ARCHITECTURE.md`), tạo worktree & dispatch Peer qua Paseo, chọn review gate, chấm phán quyết (`ACCEPT` / `CHANGES_REQUESTED` / `BLOCKED`), tích hợp & merge về `main` | **Không viết code sản phẩm** (`src/`, `tests/`), không chỉ đạo từng dòng code biến Peer thành thợ gõ |
| **Peer** | Agent độc lập chạy profile **SWE-2.1** | 1 bounded outcome theo disposition được giao (`Engineer`, `Reviewer`, hoặc `Architect` khi cần) | Không spawn agent con (Paseo là control plane duy nhất), không sửa file ngoài scope, không tự review |

> **Supervisor:** Không dùng cho repo local đơn lẻ (*Direct Human → Lead assignments need no invented Supervisor*).  
> **Architect:** Chỉ gọi on-demand (read-only) khi xuất hiện bất định kiến trúc khó đảo ngược.

---

## 2. Cấu hình Runtime Peer

Tất cả Peer trong repo này đều dùng profile **SWE-2.1**:

- `provider`: `devin/swe-2-1-medium`
- `settings.modeId`: `bypass`
- `settings.thinkingOptionId`: `high`
- `settings.features`: `{ "auto_accept": true }`

---

## 3. Phân quyền Scope & Isolation (1 Writer / 1 Moving Scope)

Không bao giờ để 2 agent ghi đồng thời vào cùng một tập file hoặc cùng một working tree. Mỗi Peer Engineer làm trên **1 Git worktree/branch local riêng** (`create_workspace` với `isolation: "worktree"`).

| Slice | Branch | Writer sở hữu | Thư mục được phép ghi | Phụ thuộc |
|---|---|---|---|---|
| **Slice 0 — Bootstrap** | `feat/bootstrap` | Peer Engineer (Bootstrap) | `package.json`, `tsconfig.json`, `src/shared/**`, `tests/shared/**` | `main` (chỉ có docs/protocol) |
| **Slice 1 — Core (CDP & Discord)** | `feat/core` | Peer Engineer A | `src/core/**`, `tests/core/**` | Slice 0 đã merge vào `main` |
| **Slice 2 — CLI, Export & Media** | `feat/cli-export` | Peer Engineer B | `src/cli/**`, `src/crawl/**`, `src/export/**`, `src/media/**`, `tests/cli/**`, `tests/crawl/**`, `tests/export/**`, `tests/media/**` | Slice 0 đã merge vào `main` |
| **Integration** | `main` | Lead (chỉ merge & verify) | Merge các branch đã `ACCEPT` | Slice 1 + Slice 2 đã `ACCEPT` |

**Luật thay đổi contract (`src/shared/**` hoặc `package.json`):**  
Engineer A và B **không tự ý sửa** `src/shared/**` hay `package.json` trong nhánh của mình. Nếu phát hiện contract thiếu/sai, phải dừng vá chắp và trả `REOPEN_REQUEST` (hoặc `DEPENDENCY_REQUEST`) kèm bằng chứng về cho Lead xử lý tập trung.

---

## 4. Giao việc & Handback của Peer

Lead giao **bounded outcome + contract + ràng buộc + acceptance criteria**, không chỉ đạo cấu trúc hàm nội bộ.

### Tín hiệu ngoại lệ (dừng sớm, không vá chắp)
- `REOPEN_REQUEST`: giả định trong `ARCHITECTURE.md` hoặc contract sai / bất khả thi.
- `DEPENDENCY_REQUEST`: thiếu interface, package hoặc kết quả từ slice khác.
- `BLOCKED`: thiếu quyền, thiếu công cụ hoặc môi trường lỗi không tự vượt qua được.

### Yêu cầu Handback theo Disposition

| Disposition | Bắt buộc phải có trong handback |
|---|---|
| **Engineer** | 1. Branch + **pinned commit SHA** (working tree sạch, dừng ghi sau handback).<br>2. Tóm tắt thay đổi và danh sách file đã sửa (khớp scope).<br>3. Lệnh test/typecheck đã chạy **sau lần ghi cuối cùng** kèm output & exit code thực.<br>4. Tự kiểm tra: giới hạn chưa cover, rủi ro còn lại, giả định đã dùng. |
| **Reviewer** (read-only) | 1. Xác nhận **pinned commit SHA** đã review.<br>2. Verdict: `APPROVE` hoặc `FINDINGS` (Reviewer không tự ra phán quyết `ACCEPT` thay Lead).<br>3. Mỗi finding viết theo chuẩn: **`trigger → consequence → evidence → checked/unchecked`** kèm mức độ (`blocker` / `major` / `minor`).<br>4. Liệt kê các nhóm rủi ro đã kiểm tra và chưa kiểm tra. |
| **Architect** (read-only, on-demand) | 1. Tái dựng vấn đề & ranh giới sở hữu/lifecycle.<br>2. Phương án đề xuất + phương án thay thế.<br>3. Phản biện mạnh nhất chống lại đề xuất & điều kiện đảo ngược. |

---

## 5. Review Gates (Fresh-Context Cross-Review)

Mọi slice trước khi merge vào `main` **bắt buộc** qua ít nhất 1 vòng independent review.

### Quy tắc độc lập & đóng băng candidate
1. **Đóng băng candidate:** Engineer dừng ghi và commit 1 SHA cố định trước khi Reviewer bắt đầu. Mọi commit mới sau đó làm **vô hiệu** review cũ.
2. **Fresh context cho vòng đầu:** Spawn 1 Peer Reviewer **mới hoàn toàn** (read-only). Brief review chỉ chứa:
   - `ARCHITECTURE.md` + acceptance criteria của slice,
   - Pinned commit SHA & `git diff main...<sha>`,
   - Mandate/lenses cụ thể cần kiểm tra.
   - **Cấm** đưa vào brief: tác giả là ai, lời giải thích thiên vị của tác giả, hay kết luận Lead mong muốn.
3. **Cross-lens bắt buộc cho repo này:**
   - **Slice 1 (`feat/core`):**
     - *Security lens (HARD GATE):* `Authorization` và `X-*` headers chỉ giữ trong RAM; cấm tuyệt đối lọt ra đĩa, log, stdout/stderr, error message.
     - *Contract usability lens:* Consumer (`cli-export`) dùng được sạch sẽ theo `src/shared/types.ts` không? Request Discord có thực sự chạy qua `fetch()` trong trang Discord không?
     - *WSL/Windows reliability lens:* Xử lý kết nối CDP, lỗi unreachable, restart Discord Windows an toàn.
   - **Slice 2 (`feat/cli-export`):**
     - *Contract compliance lens:* Không phụ thuộc chi tiết nội bộ của `core`, chỉ gọi qua `DiscordApiClient` contract.
     - *Synthesis fidelity lens:* Giữ chính xác quan hệ reply ("ai rep ai"), thread, resolved mentions, embeds/forwards; bỏ reactions.
     - *Media & resilience lens:* Tải ảnh ngay theo batch (không đợi hết crawl), chống path traversal/trùng tên, lỗi 1 ảnh không sập toàn bộ crawl, checkpoint/resume không lưu token.
4. **Re-review (Session continuity):** Khi Engineer sửa lỗi theo `CHANGES_REQUESTED`, đóng băng SHA mới và tiếp tục gửi vào **chính Reviewer của vòng trước** (kèm SHA mới + diff sửa + findings cũ) để xác nhận đóng lỗi và kiểm tra hồi quy.

---

## 6. Chấm phán quyết & Stop Bound

- **Không tin "done" hay "test xanh" một chiều:** Lead tự kiểm tra diff, đối chiếu findings từ Reviewer và xác minh kết quả chạy test/typecheck thực tế trước khi ra phán quyết `ACCEPT`, `CHANGES_REQUESTED`, hoặc `BLOCKED`.
- **Stop bound:** Tối đa **2 vòng correction / re-review** cho cùng một lớp lỗi (defect class).
  - Nếu lỗi cùng lớp tái diễn sau vòng 1: Engineer phải sửa ở mức nguyên nhân/invariant trên toàn bộ các nhánh tương tự, không vá điểm.
  - Nếu quá 2 vòng vẫn chưa đạt: **dừng vòng lặp** (exhaustion ≠ `ACCEPT`) và Lead escalate lên **Human** kèm bằng chứng + phương án.
- **Integration Gate:** Sau khi Lead merge cả Slice 1 và Slice 2 vào `main`, phải chạy full typecheck + unit/integration test trên `main` và (nếu cần) 1 lượt Integration Review trước khi bàn giao **Human** smoke-test trên Discord thật.
