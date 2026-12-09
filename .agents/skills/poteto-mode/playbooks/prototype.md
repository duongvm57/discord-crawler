### Prototype

**Bạn sở hữu quyết định thiết kế, không phải đoạn code. Prototype là công cụ dùng một lần. Bản build thật đi theo Feature.**

Đây là playbook duy nhất mà tiêu chí "thay đổi nhỏ nhất" của Laziness Protocol và ngưỡng verify đảo ngược: tốc độ quan trọng hơn độ trau chuốt, chất lượng code không quan trọng, không lập kế hoạch dài. Sự chặt chẽ nằm ở việc chọn đúng thiết kế với chi phí thấp. Chủ động đề xuất thêm biến thể người dùng chưa nghĩ tới, sẵn sàng vứt bỏ hướng sai để thử hướng khác.

1. Chốt rõ quyết định mà prototype dùng để phân định: layout nào, tương tác nào, hoặc hành vi/timing/cách tiếp cận nào. Không có quyết định cần phân định thì không làm prototype -> chuyển sang **Feature**.
2. Thu thập tham khảo nếu không gian thiết kế còn mở (bỏ qua nếu hướng đã rõ).
3. Dựng bản dùng một lần trong thư mục scratch tách biệt hoàn toàn với production source. Với quyết định hành vi hoặc timing, viết script nhỏ nhất kiểm chứng đúng câu hỏi. Không kéo production framework, không viết test thừa, không tạo abstraction.
4. Khi so sánh nhiều phương án, đặt chúng sau một bộ chuyển đổi (switcher) có nhãn rõ từng biến thể (**principle-exhaust-the-design-space** với chi phí thấp).
5. Quan sát trên đúng bề mặt thật (in timing, output thực hoặc chụp ảnh từng biến thể). Chính kết quả quan sát là kiểm chứng ở đây.
6. Trình bày các biến thể, tradeoffs và khuyến nghị. Đầu ra là quyết định kèm artifact dùng một lần, không phải code ship thẳng. Chuyển hướng đã chọn sang **Feature** (hoặc **architect**) để xây bản thật.

**Báo cáo:** các biến thể đã thử, bằng chứng quan sát được, tradeoffs, khuyến nghị và đường dẫn scratch. Nói rõ prototype là đồ bỏ đi sau khi chốt.
