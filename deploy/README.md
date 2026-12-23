# Cài đặt và vận hành

Đã chạy trên Mac (ARM64). **Chưa chạy trên máy chủ nào.**

## Trên Mac

Nhấp đúp `Start-DeeDee.command`, `Stop-DeeDee.command`, `Status-DeeDee.command` ở thư mục gốc.

- Máy chưa có nội dung thì lần đầu nạp từ `deploy/data` (một bản sao lưu), rồi tự đăng web.
- Tắt và bật lại không mất dữ liệu. **Đừng chạy `docker compose down -v`: lệnh đó xoá dữ liệu.**
- Cho người ở xa xem: ghi mỗi email được phép vào một dòng trong `deploy/allowed-mails.txt`, cần `cloudflared` từ 2026.9.2. Địa chỉ đổi sau mỗi lần Start. Script tự kiểm người lạ có bị chặn không; không chặn được thì đóng lại.
- Chạy thêm một bản thứ hai cạnh bản chính: đặt `COMPOSE_PROJECT_NAME`, `WEB_PORT`, `ADMIN_PORT`, `RELEASE_TAG` khác đi, trong một thư mục khác.

## Trên máy chủ

Cần: Linux có Docker, mở cổng 80 và 443, RAM từ 4 GB, đĩa từ 20 GB (ước lượng, chưa đo), quyền chỉ đọc repo này.

1. Trên máy đang giữ nội dung: `deploy/backup.sh`, rồi `scp` thư mục vừa tạo lên máy chủ.
2. Trên máy chủ: `git clone` repo, `cp deploy/.env.example deploy/.env`, điền đủ. Chưa có tên miền thì dùng `web.<IP gạch ngang>.sslip.io`, `admin.<…>`, `preview.<…>`.
3. `deploy/import-data.sh <thư-mục-vừa-chép>`, rồi `deploy/deploy.sh`.
4. Đăng nhập quản trị, **đổi mật khẩu mọi tài khoản**, bấm "Đăng website".

Mặc định là bản thử: web hỏi mật khẩu chung, chặn Google, không đếm lượt xem. Chuyển thành web thật: xem [docs/CHUYEN-GIAO.md](../docs/CHUYEN-GIAO.md).

## Cập nhật và quay lại

| Việc | Cách |
|---|---|
| Cập nhật code trên máy chủ | `deploy/deploy.sh`. Bản mới không trả lời thì tự chạy lại bản trước |
| Quay lại code cũ | `deploy/deploy.sh <mã commit>`. Cấu trúc database không tự lùi |
| Quay lại web đã đăng trước đó | Nút "Quay lại bản này" trong trang quản trị |
| Sao lưu | `deploy/backup.sh` |
| Khôi phục | `deploy/restore.sh <thư mục sao lưu>`. Tự sao lưu hiện tại trước |

## Còn thiếu

- CI trên GitHub chưa chạy được (tài khoản báo lỗi thanh toán). Thay bằng `deploy/ci-local.sh`.
- Sao lưu chưa tự động, chưa có giám sát.
- Link xem trước dùng một mã chung, không tự đổi. Đổi mã bằng cách xoá tệp `preview-token` trong volume `var`.
- Form chặn quá 5 lần gửi trong 10 phút từ một địa chỉ mạng.
