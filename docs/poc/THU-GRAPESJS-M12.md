# Thử dựng trang bằng GrapesJS (M1.2)

Đây là máy thử nội bộ. Không có gì ở đây lên web thật.

## Mở ở đâu

- Đăng nhập: http://localhost:3900/admin (tài khoản `admin` trong `var-studio/ACCOUNTS.local.txt`)
- Trang trống để tự dựng: http://localhost:3900/admin/studio/a1ffa58f-1e34-4e0a-b119-177a0e01c05f
- Trang mẫu đã làm sẵn: http://localhost:3900/admin/studio/b9aabba8-aa20-46cf-b24e-727c36d13bd8
- Web sau khi đăng: http://localhost:4900/khuyen-mai-mau/ và http://localhost:4900/en/khuyen-mai-mau/

Nếu không mở được, chạy trong thư mục dự án: `scripts/dev.sh start studio`

## Tạo trang mới

Ở trang đầu sau khi đăng nhập, bấm "Tạo trang mới bằng kéo thả", gõ tên trang. Trình soạn mở luôn.

## Bài cho PM: dựng một trang hoàn chỉnh, không viết mã

Ghi giờ bắt đầu và giờ xong. Tự chấm: Được / Khó / Không làm được.

| # | Việc | Cách làm | Kết quả |
|---|---|---|---|
| 1 | Kéo "Video mở đầu" vào trang, đổi tiêu đề, thêm một nút | Bấm vào khối, mở "Thiết lập" (hình bánh răng) | |
| 2 | Thêm tiêu đề, đoạn chữ, 2 hoặc 3 cột, ảnh | Kéo từ bảng khối; ảnh chọn từ thư viện hoặc tải lên | |
| 3 | Thêm "Lưới dự án", tự chọn 2 dự án | Tick trong "Thiết lập" | |
| 4 | Thêm "Form liên hệ" | Kéo khối | |
| 5 | Nhập tiếng Anh | Nút "Bản dịch EN" → gõ → "Ghi bản dịch" | |
| 6 | Xem thử máy tính, máy tính bảng, điện thoại | Nút "Xem thử" | |
| 7 | Chỉnh riêng cỡ chữ cho điện thoại | Đổi "Thiết bị" thành Điện thoại rồi chỉnh | |
| 8 | Lưu một phần làm mẫu rồi dùng lại | Chọn phần → "Lưu làm mẫu"; mẫu nằm trong bảng khối | |
| 9 | Làm hai phần giống nhau, sửa một đổi cả hai | Chọn phần → "Bản liên kết" | |
| 10 | Lưu nháp, mở lại, khôi phục một phiên bản cũ | "Lưu nháp", "Phiên bản" | |
| 11 | Duyệt và đăng | "Lưu & duyệt đăng" → "← Quản trị" → "Đăng website" | |

Ai thử: ______  Ngày: ______  Số phút: ______

## Điều nên biết trước

- Đầu trang và chân trang hiện trong khung soạn để xem, không sửa được ở đó. Thả khối vào phần giữa.
- Bố cục tiếng Việt và tiếng Anh dùng chung. "Tách bố cục EN" chỉ dùng khi tiếng Anh cần sắp xếp khác.
- Duyệt trang dùng chung bố cục là đăng cả hai ngôn ngữ.
- "Bản liên kết" chỉ liên kết trong một trang. "Mẫu" dùng được ở mọi trang nhưng là bản chép.
- Một trang có đường link hoặc ảnh trỏ sai thì **cả lần đăng bị dừng**. Khi bấm lưu, trình soạn báo luôn link nào sai. Ô link có gợi ý địa chỉ có thật (ví dụ trang Liên hệ là `/contact-us`).
- Gợi ý link có cả trang chưa duyệt. Link tới trang chưa duyệt vẫn làm dừng lần đăng mà lúc lưu không báo.
- Sửa tiếng Việt sau khi đã dịch thì dòng đó được đánh dấu ⚠ trong "Bản dịch EN".
- Chữ in đậm hoặc link nằm giữa đoạn văn sẽ mất định dạng ở bản tiếng Anh.
- Một số chữ của trình soạn (tên vài thuộc tính kiểu) có thể còn tiếng Anh. Thấy thì ghi lại.

## Thử trên điện thoại thật

Chưa làm. Web thử chỉ mở được trên máy này. Muốn mở bằng điện thoại cùng Wi-Fi thì phải cho máy chủ thử nghe cả mạng nội bộ; việc này cần chị đồng ý trước.
