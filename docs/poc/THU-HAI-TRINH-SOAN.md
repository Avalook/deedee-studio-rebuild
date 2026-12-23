# Thử hai trình soạn: cùng một trang khuyến mãi

Hai môi trường chạy trên máy này, dữ liệu riêng, thử thoải mái. Mỗi bên có một **trang mẫu** (đã dựng sẵn) và một **trang trống** để tự dựng.

| | A. Puck | B. GrapesJS |
|---|---|---|
| Trang trống để tự dựng | http://localhost:3500/editor/bc9d21bf-0384-4a45-8376-77129224e185 | http://localhost:3600/admin/studio/1cd91a51-ba43-455e-9090-e4efefa81cd7 |
| Trang mẫu (mở trình soạn) | http://localhost:3500/editor/c1ed956a-c39a-43e6-8c0e-9f5d73a73846 | http://localhost:3600/admin/studio/f1c24b03-b61d-4404-83a3-0d0cbcf8461d |
| Xem trang mẫu trên web | http://localhost:4500/khuyen-mai-mau/ | http://localhost:4600/khuyen-mai-mau/ |
| Tài khoản | `var-puck/ACCOUNTS.local.txt` | `var-grapes/ACCOUNTS.local.txt` |

Đăng nhập bằng tài khoản admin trong tệp tương ứng. Sau khi bấm duyệt, vào Bảng điều khiển bấm **"Đăng website"** thì web mới đổi.

Nếu trang không mở được (máy vừa khởi động lại):

```bash
cd /Users/quangdang/Projects/deedee-rebuild-poc-m11 && PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH" scripts/dev.sh start puck && PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH" scripts/dev.sh start grapes
```

## Đề bài (làm trên cả hai)

Trang "Ưu đãi Tết 2027", nhìn theo trang mẫu:

1. Phần đầu có ảnh nền, tiêu đề, một dòng mô tả, nút "Nhận báo giá".
2. Ba cột dịch vụ, mỗi cột ảnh, tên, mô tả.
3. Một băng ảnh lớn, chữ đè lên ảnh, tự kéo chữ tới chỗ muốn.
4. Hai dự án tiêu biểu: Jelly's Bean và Sunny Side Down (chọn từ dữ liệu, không gõ tay).
5. Một video.
6. Hai lời nhận xét khách hàng.
7. Form liên hệ.
8. Chỉnh cho điện thoại: tiêu đề nhỏ lại, chữ trên băng ảnh không tràn.
9. Làm thêm bản tiếng Anh, duyệt, đăng.

Chữ: "Giảm 15% cho dự án hoạt hình đặt trước ngày 15/01/2027." · "TVC 15 giây", "MV ca nhạc", "Video giáo dục" · "Đặt lịch sớm, nhận thêm một vòng chỉnh sửa".

## Chấm (người thử tự điền)

Ghi 1 (rất khó) đến 5 (rất dễ), hoặc "không làm được".

| Việc | Tuyền: A | Tuyền: B | PM: A | PM: B |
|---|---|---|---|---|
| Tìm và kéo khối vào trang | | | | |
| Sửa chữ | | | | |
| Chọn ảnh từ thư viện | | | | |
| Kéo chữ đè lên ảnh, đổi kích thước | | | | |
| Chọn dự án, nhận xét từ dữ liệu | | | | |
| Chỉnh riêng cho điện thoại | | | | |
| Làm bản tiếng Anh | | | | |
| Lưu, duyệt, đăng | | | | |
| Sửa lỗi lỡ tay (hoàn tác, khôi phục) | | | | |
| Trang đăng lên giống lúc soạn | | | | |
| Số phút để xong cả đề | | | | |

Ba câu cuối:

1. Có cần kéo thả tự do (đặt chữ, ảnh ở bất kỳ đâu) không, hay ghép khối có sẵn là đủ?
2. Sửa bố cục hai lần (VI và EN riêng) có chấp nhận được không?
3. Chọn bên nào, vì sao?

## Biết trước để khỏi nghĩ là mình làm sai

- **B:** sau khi kéo một phần tử tự do, phải bấm hai lần mới chọn được phần tử khác.
- **B:** khung soạn không hiện đầu trang và chân trang. Chưa có "mẫu dùng lại".
- **B:** lưu bản VI trước rồi mới chuyển sang EN; duyệt VI trước rồi mới duyệt được EN.
- **A:** duyệt là đăng cả VI lẫn EN một lúc.
- **A:** trong khối Canvas, kéo chữ hoặc ảnh bằng **nút xanh nhỏ ở góc**, kéo thẳng vào chữ không nhúc nhích.
- **A:** ô chọn ảnh chỉ liệt kê 60 ảnh đầu; muốn ảnh khác thì gõ tên vào ô tìm. Muốn tải ảnh mới thì vào "Thư viện ảnh / video".
- **Cả hai:** nhiều nhãn còn tiếng Anh (bên A nhiều hơn).
- **Cả hai:** đặt chữ tự do trên máy bàn không tự khớp trên điện thoại.
