# Năng lực chỉnh sửa của POC

Ký hiệu nguồn: **Sẵn** = Puck/Payload có sẵn; **Cấu hình** = khai báo khối, trường; **Tự viết** = code riêng phải bảo trì; **Không** = chưa hỗ trợ.

Kết quả: **Đạt** = đã thao tác thật và kiểm trên dữ liệu đã lưu; **Một phần**; **Chưa kiểm**; **Không**.

Bằng chứng: `T` = `bench/editor-ui.mjs` (15/15), `N` = `bench/acceptance.mjs` (15/15), `Q` = `bench/admin-ui.mjs`.

## 1. Quản lý nội dung

| # | Yêu cầu | Nguồn | Kết quả |
|---|---|---|---|
| C1 | Thêm, sửa, xoá dự án và bài viết | Sẵn | Một phần: dự án đạt (Q), bài viết chưa kiểm |
| C2 | Tải ảnh, video lên | Sẵn | Đạt (Q) |
| C3 | Thư viện media, chặn xoá tệp đang dùng | Sẵn + Tự viết | Đạt (N) |
| C4 | Hai ngôn ngữ VI / EN | Cấu hình | Đạt (Q). Bài mới phải tạo ở tiếng Việt trước |
| C5 | SEO (tiêu đề, mô tả) | Cấu hình | Đạt cho tiêu đề (Q); mô tả chưa kiểm |
| C6 | Nháp / đã đăng, xem trước | Sẵn + Tự viết | Đạt (N) |

## 2. Trình chỉnh sửa khối

| # | Yêu cầu | Nguồn | Kết quả |
|---|---|---|---|
| B1 | Thêm section, khối | Sẵn | Đạt (T) |
| B2 | Kéo đổi thứ tự | Sẵn | Đạt (Q) |
| B3 | Xoá, nhân đôi | Sẵn | Đạt (T) |
| B4 | Ẩn section / khối, theo từng thiết bị | Tự viết | Đạt trên điện thoại (T) và máy bàn (Q) |
| B5 | Màu nền; ảnh, video nền | Cấu hình | Một phần: màu đạt (Q), ảnh và video nền chưa kiểm |
| B6 | Màu chữ, font, cỡ, độ đậm, giãn dòng | Tự viết | Một phần: màu và cỡ đạt (Q), phần còn lại chưa kiểm. Font chọn trong danh sách có sẵn |
| B7 | Padding, margin, khoảng cách | Tự viết | Một phần: padding, margin đạt (Q), khoảng cách chưa kiểm |
| B8 | Khối lồng nhau | Sẵn | Đạt (T) |
| B9 | Mẫu dùng lại | Tự viết | Đạt (Q). Chèn mẫu là **chép**, không đồng bộ |

## 3. Dựng trang trực quan

| # | Yêu cầu | Nguồn | Mức tự do | Kết quả |
|---|---|---|---|---|
| V1 | Tạo trang trắng, không code | Tự viết | — | Đạt (T) |
| V2 | 2–3 cột | Cấu hình | Bố cục | Đạt (T) |
| V3 | Kéo chữ, ảnh, nút, video vào | Sẵn | Thành phần | Đạt (T) |
| V4 | Kéo chuột di chuyển, đổi kích thước | Tự viết (khối Canvas) | Từng điểm ảnh, chỉ trong Canvas | Đạt, mới thử chuột trên Chrome (T) |
| V5 | Nhập width / height | Tự viết | Thành phần | Chưa kiểm |
| V6 | Chữ đè lên ảnh | Tự viết (Canvas) | Từng điểm ảnh | Đạt (T) |
| V7 | Thứ tự lớp (z) | Tự viết (ô số) | Từng điểm ảnh | Chưa kiểm |
| V8 | Bố cục riêng máy bàn / bảng / điện thoại | Tự viết | Thành phần | Một phần: điện thoại đạt (T), bảng chưa kiểm |
| V9 | Section mới ngoài danh sách nghiệp vụ | Cấu hình | Bố cục | Đạt (T) |
| V10 | Đóng rồi mở lại, còn nguyên | Sẵn + Tự viết | — | Đạt (T) |
| V11 | Hoàn tác / làm lại | Sẵn | — | Đạt (T), mất khi đóng trang |
| V12 | Khôi phục phiên bản cũ | Sẵn + Tự viết | — | Đạt (T), giữ 50 bản mỗi trang |

## 4. Chưa hỗ trợ (không bỏ âm thầm)

| # | Yêu cầu | Muốn có thì |
|---|---|---|
| X1 | Bắt dính, đường gióng | Tự viết thêm trên Canvas |
| X2 | Xoay lớp | Tự viết |
| X3 | Chọn nhiều, gom nhóm | Tự viết; Puck không có sẵn |
| X4 | Đậm, liên kết một phần chữ trong khối Text của trang | Thêm trình soạn rich text. Bài viết và dự án viết được bằng cú pháp `**đậm**` |
| X5 | Người dùng tự chọn hiệu ứng chuyển động | Thêm cấu hình hiệu ứng |
| X6 | Đổi thứ tự khối riêng theo thiết bị | Hiện phải nhân đôi rồi ẩn |
| X7 | Mẫu đồng bộ (sửa một nơi, đổi mọi nơi) | Thiết kế "component dùng chung" |
| X8 | Tải font riêng | Thêm quản lý font |
| X9 | Kéo thả bằng cảm ứng | Chưa kiểm |

## Puck đáp ứng bao nhiêu phần trăm?

Tính trên 21 yêu cầu dựng trang trong đề bài (B1–B9, V1–V12), mỗi yêu cầu tính một điểm.

| Lấy từ đâu | Số yêu cầu | Tỷ lệ |
|---|---|---|
| Puck có sẵn | 6 (B1, B2, B3, B8, V3, V11) | **29%** |
| Puck + cấu hình | thêm 3 (B5, V2, V9) | cộng dồn **43%** |
| Phải tự viết code | 12 | **57%** |

Kết quả kiểm trên cả hệ: 15 đạt (71%), 4 một phần, 2 chưa kiểm (V5, V7). Các mục ở phần 4 nằm ngoài 21 yêu cầu này.

Nói gọn: Puck lo phần kéo thả theo khối. Phần "tự do như trình thiết kế" (kéo giãn, đặt lớp, chỉnh riêng từng thiết bị) là code của mình và phải tự bảo trì. Tỷ lệ này coi mọi yêu cầu nặng như nhau, nên chỉ là ước lượng thô.
