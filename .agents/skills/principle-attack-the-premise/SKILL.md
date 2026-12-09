---
name: principle-attack-the-premise
description: "Áp dụng khi hai hoặc nhiều bản sửa cùng chung một giả định (premise) đều fail cùng một gate. Viết rõ giả định đó ra và kiểm chứng trực tiếp trước khi viết thêm bản sửa nào dựa trên nó."
disable-model-invocation: true
---

# Attack the Premise

Khi hai hoặc nhiều bản sửa chia sẻ cùng một giả định đều fail cùng một gate, hãy nghi ngờ chính giả định đó chứ không phải các bản sửa.

- Viết rõ giả định ra thành một câu duy nhất mà mọi bản sửa thất bại đều mặc nhiên tin là đúng.
- Kiểm chứng trực tiếp giả định đó trước lần sửa tiếp theo. Tìm một quan sát sẽ cho kết quả khác đi nếu giả định sai, rồi thực hiện nó. Nhìn vào phân bố của các lỗi chứ không chỉ độ lớn của chúng.
- Nếu bằng chứng bác bỏ giả định, tìm điểm chung giữa các thất bại mà giả định cũ không dự đoán được. Nếu một thành phần luôn rơi vào phía thua, sửa nguyên nhân đẩy nó vào đó thay vì thêm cơ chế dọn hậu quả phía sau.

Không bắt đầu lần sửa kế tiếp khi giả định chưa được viết ra và kiểm chứng.
