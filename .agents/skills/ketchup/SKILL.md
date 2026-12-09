---
name: ketchup
description: "Tóm tắt ngắn gọn cho người dùng những gì đã thay đổi trong phiên từ tin nhắn cuối cùng của họ bằng ngôn ngữ dễ hiểu kèm hình trực quan, và liệt kê mọi mục đang chờ họ quyết định. Dùng cho /ketchup."
disable-model-invocation: true
---

# Ketchup

Cập nhật cho người dùng mọi thay đổi kể từ tin nhắn gần nhất họ gửi trước `/ketchup`, giúp họ hiểu bản chất từng thay đổi chứ không chỉ trạng thái, rồi liệt kê đủ mọi quyết định đang chờ họ để họ chốt được ngay từ câu trả lời này. Thông báo hệ thống và kết quả worker không tính là tin nhắn của người dùng.

Dùng giọng văn của [`/bro`](../bro/SKILL.md): từ ngữ bình thường, câu ngắn, không biệt ngữ rườm rà. Nói điều gì thay đổi cho người dùng thay vì kể quy trình bạn đã làm. Bỏ hash, đường dẫn dài, câu lệnh, số build trừ khi người dùng cần chúng để hành động.

## Thu thập trạng thái (read-only)

Giữ lượt này chỉ đọc: không sửa code, không khởi chạy app hay job mới. Gom mọi việc bạn đã làm, báo cáo từ các worker Paseo (`list_agents`, `get_agent_status`) và trạng thái hiện tại của từng branch/PR/test. Kiểm tra mọi con số đối chiếu với dữ kiện gốc.

Một **action item** là lựa chọn hoặc bước chỉ người dùng làm được (chọn hướng sản phẩm, duyệt, thao tác không thể đảo ngược, hoặc cấp quyền). Mọi việc bạn tự làm tiếp được không phải action item. Không bịa thêm việc để làm dài câu trả lời.

## Viết câu trả lời

Dồn chữ cho các mục cần quyết định, không kể lể dài dòng. Phần "chuyện gì đã xảy ra" giữ dưới 100 từ (không tính hình ảnh).

1. Mở đầu bằng một câu ngắn nêu rõ thứ đang chờ người dùng (hoặc nói không có gì đang chờ).
2. Trình bày phần đã xảy ra: nhúng ảnh/video/sơ đồ trước (nếu có), sau đó mỗi đầu việc người dùng giao tóm gọn trong một gạch đầu dòng (kết quả + trạng thái: xong, đang chạy, lỗi, hay chưa kiểm tra). Không bao giờ đánh dấu "xong" thứ vẫn đang chờ người dùng. Nêu trong một dòng phần việc bạn còn tự làm tiếp được.
3. Liệt kê action items: nêu rõ quyết định cần chốt, lựa chọn khuyến nghị của bạn, ảnh hưởng tới người dùng, bằng chứng và mức rủi ro (kể cả khi rủi ro thấp). Với lựa chọn giữa nhiều phương án, nêu lợi ích và chi phí của từng phương án.

## Hình ảnh / Sơ đồ (Visuals)

Chỉ vẽ sơ đồ (Mermaid hoặc ảnh thật đã chụp) khi nhìn hình dễ hiểu hơn đọc chữ (luồng hệ thống, chuỗi phụ thuộc branch/PR, trước và sau khi sửa). Không vẽ danh sách trạng thái hay bảng dưới dạng hình. Mỗi sơ đồ tối đa 6 ô, mỗi ô tối đa 8 từ; không lặp lại cùng một dữ kiện vừa trong hình vừa trong chữ; không bịa số liệu hay vẽ màn hình chưa từng chụp.
