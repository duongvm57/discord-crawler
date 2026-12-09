---
name: principle-sequence-verifiable-units
description: "Áp dụng cho công việc nhiều bước (sweeps, migrations, chuỗi chỉnh sửa tương tự) và cách xếp commit/PR. Chia việc thành các đơn vị nhỏ kết thúc bằng trạng thái verify được, kiểm tra từng đơn vị trước khi sang đơn vị sau."
disable-model-invocation: true
---

# Sequence work into verifiable units

Sắp xếp công việc thành từng đơn vị nhỏ mà mỗi đơn vị kết thúc ở trạng thái có thể kiểm chứng, không đi tiếp cho tới khi đơn vị hiện tại xanh.

Trong một đợt sweep, migration hay chuỗi sửa lặp, mỗi đơn vị là một khung khép kín: trạng thái chuẩn ban đầu -> một thay đổi -> chạy check -> đi tiếp. Vẫn chạy check cho từng đơn vị ngay cả khi chỉnh sửa do script thực hiện.

Giao hàng theo đúng thứ tự tự chứng minh với reviewer: failing test trước rồi mới tới bản sửa; bước xóa phần thừa trước bước đổi cấu trúc; baseline trước bản tối ưu. Mỗi commit tự đứng vững độc lập.
