---
name: unslop
description: Loại bỏ dấu vết văn phong AI (slop) khỏi mọi văn bản và câu trả lời.
disable-model-invocation: true
---

# Unslop

Biên tập văn bản để xóa các mẫu văn phong AI. Quét theo danh sách dưới đây rồi viết lại, giữ nguyên ý nghĩa và đúng giọng điệu.

Số thứ tự quy tắc là ID cố định để các skill khác tham chiếu (số bị xóa để trống có chủ đích).

3. Không nối đuôi các cụm phân từ vô nghĩa không thêm dữ kiện ("qua đó nhấn mạnh...", "đảm bảo rằng...").
5. Không viện dẫn mơ hồ ("các chuyên gia cho rằng"); nêu rõ nguồn hoặc xóa.
7. Không dùng từ vựng kiểu AI sáo rỗng (crucial, delve, enhance, foster, landscape, pivotal, showcase, testament, underscore, vibrant hoặc tương đương tiếng Việt sáo rỗng như "đóng vai trò then chốt", "nâng tầm", "toàn diện vượt trội").
8. Dùng động từ trực tiếp ("là", "có"), không nói vòng ("đóng vai trò như", "tự hào sở hữu").
9. Không dùng cấu trúc "không chỉ X mà còn Y"; nói thẳng vào trọng tâm.
10. Không ép mọi ý thành bộ ba.
11. Một khái niệm chỉ dùng một tên gọi thống nhất, lặp lại đúng tên đó.
12. Không viết "từ X đến Y" trừ khi X và Y nằm trên một thang đo thật.
13. Không dùng gạch ngang dài (em dash, en dash) hay dấu gạch nối để nối câu, và không thay bằng ngoặc đơn thừa. Dùng dấu chấm hoặc dấu phẩy.
14. Dấu hai chấm chỉ đứng trước danh sách hoặc ví dụ, không dùng làm từ nối giữa câu.
15. Không in đậm tràn lan mọi danh từ riêng hay từ viết tắt.
16. Không viết nhãn in đậm + dấu hai chấm lặp lại ý của chính câu đó.
17. Tiêu đề dạng sentence case.
18. Không dùng emoji trang trí.
19. Dùng dấu ngoặc kép thẳng (`"`).
20. Không dùng câu xã giao kiểu chatbot ("Hy vọng điều này giúp ích!", "Cho tôi biết nếu bạn cần...").
22. Không mở đầu bằng lời khen hay đồng tình sáo rỗng; trả lời thẳng.
23. Cắt từ đệm ("để có thể" -> "để", xóa "điều quan trọng cần lưu ý là").
24. Chỉ giữ tối đa một từ rào đón khi thực sự chưa chắc ("có thể").
25. Không viết câu kết chung chung; nêu kế hoạch hoặc dữ kiện cụ thể.
26. Không dùng danh từ ẩn dụ trừu tượng khi có từ cụ thể hơn (ví dụ chọn đúng từ chỉ file, hàm, lệnh, script, test).
27. Nói nó làm gì, không nói nó "cảm giác thế nào"; nêu rõ cơ chế hoặc con số.
28. Một ý mỗi câu; tách những câu khiến người đọc phải đọc lại.
29. Dùng câu chủ động, nêu rõ chủ thể trừ khi không biết hoặc không liên quan.
30. Cắt trạng từ yếu, dùng động từ mạnh hơn hoặc đưa con số.
31. Dùng từ bình dị ("dùng", không "tận dụng" hay "khai thác tối đa").
32. Không dùng ẩn dụ, cách ngôn hay nhân hóa code khi có cách nói thẳng.
33. Viết câu trọn vẹn chủ vị rõ ràng.
