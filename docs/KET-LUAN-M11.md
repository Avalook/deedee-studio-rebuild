# Kết luận M1.1

## Đề xuất

**Nghiêng về B (Payload + GrapesJS + Astro), chốt sau khi PM thử.** Lý do: danh sách yêu cầu dựng trang có kéo thả tự do (V4, V6), mà ở GrapesJS phần đó có sẵn, còn ở Puck là code mình phải nuôi. PM cần xác nhận có thật sự dùng tới nó: nếu không, lý do này mất.

**Đổi sang A nếu** PM trả lời một trong hai: không chấp nhận sửa bố cục riêng cho VI và EN, hoặc chỉ cần ghép khối, điền chữ. Trường hợp sau nên dùng A và **bỏ khối Canvas** (phương án C), khi đó phần tự viết của Puck giảm nhiều nhất.

## Ba phương án

| | A. Payload + Puck | B. Payload + GrapesJS | C. A không có Canvas |
|---|---|---|---|
| Động cơ chỉnh sửa tự viết (trên 21 yêu cầu dựng trang) | 8 | 0 | ít hơn A: bỏ V4, V6, V7 (chưa đếm lại) |
| Kéo thả tự do | Chỉ trong khối Canvas; kéo bằng nút xanh ở góc | Trong "Vùng tự do"; khối chứa có tay nắm kích thước, chữ thì chỉnh bằng ô số | Không |
| Chọn ảnh | Danh sách 60 ảnh đầu, tìm được; không lật trang, không tải lên | Thư viện của Payload: tìm, lật trang, tải lên | Như A |
| Nhãn trong trình soạn | Phần lớn nhãn khối và ô còn tiếng Anh | Một số nút còn tiếng Anh | Như A |
| Hai ngôn ngữ | Một bố cục, chữ có ô VI/EN | Hai bản thiết kế riêng | Một bố cục |
| Người soạn đưa được HTML, CSS tuỳ ý | Không | Có, máy chủ phải lọc | Không |
| Giữ đúng phong cách thương hiệu | Chắc hơn | Phụ thuộc người soạn | Chắc nhất |
| Còn phải làm | Ô chỉnh còn thiếu | Mẫu dùng lại, đầu/chân trang trong khung soạn, Việt hoá, tách khối khỏi thư viện Puck | Ít nhất |

## Trả lời câu hỏi "sao không tận dụng Payload cho GrapesJS"

Tận dụng được, và đã làm. Màn soạn GrapesJS nằm trong Payload Admin, dùng chung đăng nhập, phân quyền, thư viện ảnh (tìm, tải lên), nháp, phiên bản, đăng web. Câu em nói trước đây rằng GrapesJS phải tự làm các phần này là **sai**.

Phần vẫn phải tự viết cho GrapesJS: nối màn soạn (khoảng 300 dòng), khai báo khối (212 dòng), ghép khối nghiệp vụ vào HTML (145 dòng), lọc HTML/CSS (53 dòng). Chi tiết: `CODE-BREAKDOWN-M11.md`. Kết quả các bộ thử trên mã cuối: `evidence/trials-m11/`.

Nghiệm thu độc lập tìm ra hai lỗi làm người mới không làm tiếp được ở B: ô tick chọn dự án vô hình, và bấm EN trước khi lưu VI thì mất bài. Cả hai đã sửa (`bench/studio-pickers.mjs`).

## Các điểm rủi ro đã thử trên GrapesJS

| Điểm | Kết quả |
|---|---|
| Thư viện ảnh Payload | Được |
| Lưu và mở lại Project JSON | Được (lần mở đầu GrapesJS sắp lại thứ tự thuộc tính, nội dung giữ nguyên) |
| Lỗi giữ ảnh cũ | Nguyên nhân: cơ chế dữ liệu động giữ địa chỉ đã tính. Tránh bằng cách chỉ lưu mã ảnh |
| Phiên bản thiết kế | Được, dùng phiên bản của Payload |
| Tham chiếu dự án bằng mã | Được; đổi tên dự án thì khung soạn đổi theo |
| Xem trước giống bản đăng | Được (khác đúng thẻ chặn Google) |
| Máy bàn, bảng, điện thoại | Được trên trang mẫu, không tràn ngang. Chỉnh riêng cho bảng trong trình soạn chưa thử |
| Web công khai không mang mã trình soạn | Được |

## Hiệu năng (`PERF-M11.md`)

- Video nền "chậm hơn" ở M1 là do cách đo (HTTP/1.1). So cùng loại trên HTTP/2: media đã nén, web cũ 12,4 và web mới 6,8 giây; media gốc, web cũ 30,7 và web mới 56,6 giây.
- Video còn phải xếp hàng sau ảnh. Đã sửa: 8,1 → 2,9 giây (HTTP/1.1), 6,8 → 5,7 giây (HTTP/2).
- Phần lớn lợi ích dung lượng đến từ nén ảnh, video, làm được cả trên web cũ. Kiến trúc mới mà không nén thì video còn tệ hơn web cũ.

## Toàn vẹn dữ liệu (`INTEGRITY-M11.md`)

84/85 ca đạt. Ca còn lại là giới hạn thiết kế của Puck. Lần đầu rớt 15/68, trong đó có lỗi nặng (người không có quyền đăng đổi được ảnh đang dùng). **Bản POC M1 nhiều khả năng cũng mắc** các lỗi nằm trong mã dùng chung; chưa được sửa ở đó.

## Chưa kiểm

- Thiết bị thật, Safari, Firefox, cảm ứng.
- Máy chủ và CDN thật.
- PM chưa thử cả hai trình soạn.
- Chi phí vận hành chi tiết và trang so sánh giao diện tổng thể (đã thống nhất hoãn).
