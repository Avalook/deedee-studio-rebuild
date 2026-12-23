# Hạn chế, lỗi còn biết và nợ kỹ thuật (POC M1)

## Khác web thật

| Chỗ | POC | Web thật |
|---|---|---|
| Trang chủ, máy tính | Có khối nhận xét khách hàng (đề bài yêu cầu) | Ảnh chụp ngày 22/12 không thấy khối này |
| Trang Tuyển dụng, Chính sách riêng tư | Có mục menu/liên kết nhưng POC chưa dựng trang | Có trang |
| Chân trang | © 2025, hai văn phòng ở mọi khổ màn hình | Bản máy tính ghi © 2022, một văn phòng; bản điện thoại © 2025, hai văn phòng |
| Tin tức | Bài mới nhất theo bản dữ liệu nhập | Web thật có bài mới hơn (dữ liệu POC lấy từ bản chụp cũ hơn) |
| Chi tiết dự án | Ảnh đại diện trailer, bấm mới tải trình phát | Trình phát YouTube tải sẵn; có viền sóng giữa hai nền |
| Video đầu trang | 720p, không tiếng, 7,1 MB | 720p/1080p tuỳ mạng (bản gốc 44 MB) |
| Form | Ghép từ khối chung, ô điện thoại không có mã quốc gia | Form Wix |
| Liên kết hỏng được bỏ qua khi đăng | `/careers`, `/privacy-policy`, `/en/aboutus/`, `/service/`, một tệp video (`services/publisher/known-missing.json`) | — |
| Dữ liệu | 91 bài và 6 dự án chưa ghép bản dịch, một ảnh emoji thiếu | — |

## Trình chỉnh sửa

- Canvas: không bắt dính (snap), không xoay, không chọn nhiều lớp. Lớp bị che hẳn phải chọn qua Outline. Nút kéo hiện trên mọi lớp, không ghi tên lớp. Kéo được ra ngoài khung mà không bị chặn.
- Chỉ thử bằng chuột trên Chrome. Chưa thử cảm ứng, Safari, Firefox cho phần soạn thảo.
- Một phần nhãn còn tiếng Anh (Design, Visibility, Publish changes…).
- Trình chỉnh sửa tải toàn bộ snapshot mỗi lần mở; dữ liệu lớn lên sẽ chậm dần.

## Xuất bản và vận hành

- Khoá đăng bài và khoá sửa giả định **một tiến trình** CMS.
- Bản đăng cũ **không tự dọn** (mỗi bản khoảng vài trăm MB).
- Chặn xoá media chỉ xét bản đã đăng và bản nháp hiện tại, **không xét phiên bản cũ**: khôi phục bản cũ có thể thiếu ảnh.
- Token xem trước dùng chung, không xoay vòng. Media ở cổng 3400 ai truy cập được máy cũng đọc được.
- Sao lưu chạy tay, nằm cùng máy, không gồm thư mục releases và tệp `.env`.
- Form chỉ lưu database, không báo email.
- Chưa có CI/CD, chưa có giám sát.

## Phát hiện khi QA độc lập, chưa sửa

- **Đổi media không qua duyệt**: người thiết kế sửa mô tả ảnh (alt) đã đăng được, lần đăng sau sẽ mang theo. Media chưa có nháp.
- Link hỏng trong bản nháp đã duyệt chặn mọi lần đăng; thông báo lỗi chỉ tên tệp HTML, chưa chỉ ra trang và khối cần sửa. Xem trước vẫn chạy nhưng không hiện cảnh báo trên màn hình (chỉ ghi trong log).
- Chưa có màn hình xem form khách gửi (đọc bằng lệnh trong README).
- Người thiết kế không tự xoá được trang mình tạo.

## Chưa kiểm

- Máy chủ thật, tên miền, HTTPS, CDN.
- Firefox: bản của Playwright không khởi động được trên máy này ("Could not find profile folder").
- Điện thoại thật.
- Nâng phiên bản schema bố cục (mới có phiên bản 1).
- Số liệu người dùng thật (field data); mọi số tốc độ là đo phòng lab.
