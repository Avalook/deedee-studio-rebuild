# Website DeeDee Animation Studio, bản mới

Web công khai tĩnh, trang quản trị có trình kéo thả, form liên hệ. Chạy bằng app trên Mac hoặc trọn trong Docker. **Chưa thay deedeestudio.net.**

| Bạn là | Đọc |
|---|---|
| Người sửa web | [App DeeDee Studio](docs/APP.md), [Hướng dẫn sử dụng](docs/HUONG-DAN-SU-DUNG.md) |
| Người nhận bàn giao, người quyết định thay web cũ | [Chuyển giao](docs/CHUYEN-GIAO.md) |
| Người cài máy chủ | [deploy/README.md](deploy/README.md) |
| Lập trình viên | [Kiến trúc](docs/ARCHITECTURE.md), [Mô hình dữ liệu](docs/DATA-MODEL.md) |

## Chạy trên Mac

Mở Docker Desktop, rồi nhấp đúp `Start-DeeDee.command`.

| | Địa chỉ |
|---|---|
| Website | http://localhost:8081 |
| Trang quản trị | http://localhost:8082/admin |

Mật khẩu: `deploy/site-password.local.txt` (web) và `deploy/ACCOUNTS.local.txt` (quản trị). Hai tệp chỉ có trên máy, không lên Git.

Máy mới chưa có nội dung: đặt một bản sao lưu vào `deploy/data` trước lần chạy đầu. Gói bàn giao đã có sẵn.

## Kiểm thử

Cần Node 24.22.3, pnpm 10.33.0, Google Chrome và web đang chạy. Cài thư viện một lần bằng `pnpm install`, rồi đặt biến môi trường:

```bash
export CMS_URL=http://localhost:8082 SITE_URL=http://localhost:8081 DD_VAR=$PWD/deploy SITE_PASS=$(awk '{print $NF}' deploy/site-password.local.txt)
```

| Lệnh | Kiểm gì |
|---|---|
| `deploy/ci-local.sh` | Kiểu dữ liệu, bài kiểm đơn vị, dựng app và web |
| `node bench/studio-pages.mjs` | Mọi trang mở được trong trình kéo thả và lưu không mất gì |
| `node bench/studio-ui.mjs /tmp/dd-ui` | Thao tác kéo thả thật, phân quyền, đăng bài |
| `node bench/studio-recover.mjs` | Tắt trình duyệt chưa lưu vẫn lấy lại được bài |
| `node bench/effects.mjs` | 17 hiệu ứng và thao tác trên web |
| `TEST_VIDEO=<tệp mp4 nhỏ> node bench/staging-check.mjs` | Toàn hệ thống: quyền, form, đăng, quay lại |
| `node bench/security-m12.mjs /tmp/dd-sec` | Mã độc gửi thẳng vào API |
| `node bench/parity.mjs /tmp/dd-parity` | So với deedeestudio.net: chiều cao, tràn ngang, ảnh vỡ |

Các bài kiểm tạo trang thử rồi tự xoá, và có đăng web. Chỉ chạy trên máy thử, không chạy trên web thật.
