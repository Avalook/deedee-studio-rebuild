# Chuyển giao: từ web cũ sang bản mới

Trạng thái: bản mới chạy đủ trên máy Mac. **Chưa thay web thật.** deedeestudio.net, DNS và repo cũ chưa bị đụng tới.

## Cũ và mới

| Phần | Web cũ | Bản mới |
|---|---|---|
| Trang web | 555 tệp HTML chép từ Wix, mỗi trang một tệp riêng | Dựng từ một bộ khối chung, sửa khối là mọi trang dùng nó đổi theo |
| Sửa nội dung | App chạy trên từng máy, bấm là đẩy thẳng lên GitHub | Trang quản trị có tài khoản, nháp, duyệt, quay lại |
| Dữ liệu | Nằm trong HTML | Postgres |
| Nơi chạy | GitHub Pages | Cần máy chủ có Docker (chưa chọn) |
| Form | Supabase | Dịch vụ form riêng, lưu Postgres, xem ở "Khách liên hệ" |
| Địa chỉ trang | 555 địa chỉ cũ | Giữ được cả: 502 còn nguyên, 52 tự chuyển hướng. Địa chỉ còn lại là chính trang báo lỗi `/404.html` |

Sơ đồ kỹ thuật: [ARCHITECTURE.md](ARCHITECTURE.md). Cách sửa web: [HUONG-DAN-SU-DUNG.md](HUONG-DAN-SU-DUNG.md).

## Một gói gồm gì

| Thành phần | Có trên GitHub? |
|---|---|
| Mã nguồn | Có |
| `deploy/data`: nội dung, ảnh, tin khách gửi, tài khoản quản trị | **Không.** Chỉ nằm trong tệp gói, giữ riêng |

`deploy/data` có mật khẩu và thông tin khách. Không gửi qua chat hay email.

Tạo gói mới từ một phiên bản đã đánh dấu: `deploy/package.sh <phiên bản> <thư mục chứa>`.

## Chạy gói trên một máy Mac khác

Cần Docker Desktop và Internet cho lần đầu.

1. Giải nén gói.
2. Nhấp đúp `Start-DeeDee.command`. Lần đầu mất vài phút: dựng app, nạp nội dung, đăng web. Nếu macOS chặn tệp tải về: Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Vẫn mở.
3. Địa chỉ hiện trong cửa sổ đó. Mật khẩu nằm ở `deploy/site-password.local.txt` và `deploy/ACCOUNTS.local.txt`.

## Sao lưu và khôi phục

```bash
deploy/backup.sh
```

Ra một thư mục trong `backups/`. Khôi phục: `deploy/restore.sh <thư-mục-đó>`. Lệnh này tự sao lưu dữ liệu hiện tại trước khi ghi.

Sao lưu đang phải chạy tay và nằm cùng máy. Khi có máy chủ thật cần đặt lịch hằng ngày và chép ra nơi khác.

## Còn phải xong trước khi thay web thật

| Việc | Ai | Vì sao |
|---|---|---|
| Nghiệm thu trình kéo thả và giao diện | PM | Sau bước này mới bỏ hẳn trình cũ |
| Chọn nơi chạy | Chủ dự án | Trang quản trị và form cần máy chủ chạy liên tục; GitHub Pages không chạy được hai phần này |
| Cách báo khi có khách gửi form | Chủ dự án | Hiện phải vào "Khách liên hệ" để xem, chưa có email báo |
| Gỡ duyệt hai trang thử `khuyen-mai-mau`, `khuyen-mai-tu-dung` | Người sửa web | Đang là trang đã duyệt |
| Xoá các lượt gửi form thử | Lập trình viên | Đều là dữ liệu kiểm thử |
| Đổi mật khẩu mọi tài khoản, tạo tài khoản riêng từng người | Quản trị | Đang là tài khoản thử |
| Cập nhật bài đăng trên web cũ sau 10/12/2026, nếu có | Người sửa web | Bản mới lấy dữ liệu tới commit `54695ee` |
| Thử trên điện thoại thật | PM | Mới thử bằng Chrome giả lập khổ màn hình |

## Các bước thay web thật

**Chỉ làm khi có người duyệt rõ ràng.** Web cũ chạy nguyên tới bước 5.

1. Dừng đăng bài ở hệ cũ. Sao lưu dữ liệu app cũ trên mọi máy đang dùng.
2. Dựng máy chủ theo [deploy/README.md](../deploy/README.md) với tên miền phụ. Kiểm như staging.
3. Hạ TTL của bản ghi web trước một ngày. Chép lại toàn bộ DNS hiện tại.
4. Trên máy chủ, trong `deploy/.env`: đặt `SITE_HOST=deedeestudio.net`, bật `COMPOSE_FILE=compose.yml:compose.live.yml`, điền `GA_ID` của web cũ. Chạy `deploy/deploy.sh`, rồi bấm "Đăng website" để mọi địa chỉ trong trang đúng tên miền.
5. Đổi bản ghi A của tên miền gốc và `www` sang máy chủ mới. **Giữ nguyên MX, SPF và các TXT**: đổi nhầm là mất email công ty.
6. Kiểm: HTTPS, 555 địa chỉ cũ (`bench/url-live.mjs`), gửi thử form, `robots.txt`, `sitemap.xml`, Google Analytics có lượt xem.
7. Theo dõi Search Console và lỗi 404 ít nhất hai tuần. Chưa xoá repo cũ, chưa huỷ Wix hay Supabase.

**Đường lùi:** trỏ lại các bản ghi A cũ của GitHub Pages. Repo cũ còn nguyên nên web cũ hiện lại ngay khi DNS cập nhật.

## Sau này sửa giao diện

| Muốn đổi | Sửa ở |
|---|---|
| Kiểu dáng, hiệu ứng của một khối | `packages/ui/src/blocks`, `packages/ui/src/styles.css`, `packages/ui/src/client.ts` |
| Các ô chỉnh của khối trong trình kéo thả | `packages/ui/src/grapes/blocks.ts` |
| Màu, phông chữ, menu | Không cần code: Cài đặt website |

Sửa xong: nhấp đúp `Start-DeeDee.command` để dựng lại, bấm "Đăng website", chạy các bài kiểm trong [README](../README.md).
