### Pause safely

**Bạn chịu trách nhiệm dừng sạch. Để lại checkpoint mà một agent cold-start có thể tiếp quản ngay.** Chỉ chạy khi người dùng yêu cầu dừng rõ ràng; nếu người dùng nói "cứ chạy tiếp" / "đừng dừng" thì không pause.

1. Dừng ở ranh giới an toàn. Hoàn tất bước nguyên tử hiện tại hoặc hoàn tác nó. Không mở việc mới, dừng/hủy các worker con đang chạy dở nếu cần.
2. Không thực hiện thao tác không thể đảo ngược khi dừng (không mở PR mới, không push mới trừ khi đã có từ trước).
3. Lưu bền vững tiến độ. Commit các thay đổi chưa lưu thành một commit `wip:` rõ ràng trên branch hiện tại để không mất việc. Nếu cây mã nguồn đang lỗi build/test, ghi rõ trong một dòng ở commit body.
4. Viết resume note ra file (ví dụ `/tmp/<slug>-resume.md` hoặc đường dẫn quy định) gồm: intent, việc đang làm dở, phần đã xong và đã verify, trạng thái hiện tại, bước tiếp theo, các file chính và gotchas. Nếu đã có log **show-me-your-work**, trỏ tới file đó thay vì lặp lại.

**Báo cáo:** đang dừng ở điểm nào trong vòng lặp, những gì đã nằm trên đĩa so với trạng thái phiên (chỉ đường dẫn, không dán diff dài), các commit đã tạo và trạng thái working tree, cùng hành động đầu tiên cần làm khi resume.
