# Môi trường staging

Chưa chạy trên máy chủ nào (image đã build và chạy trên Mac, ARM64). Không đụng deedeestudio.net và DNS của nó.

## Chạy trên Mac (không cần máy chủ)

Nhấp đúp `Start-DeeDee.command`, `Stop-DeeDee.command`, `Status-DeeDee.command` ở thư mục gốc.

- Lần đầu: nạp nội dung từ repo M1.2 trên cùng máy, tự sinh mật khẩu mới, đăng web. Mật khẩu nằm ở
  `deploy/site-password.local.txt` (vào web) và `deploy/ACCOUNTS.local.txt` (quản trị). Hai tệp này không lên Git.
- Tắt và bật lại không mất dữ liệu (nằm trong volume Docker). Đừng chạy `docker compose down -v`: lệnh đó xoá dữ liệu.
- Ra Internet: ghi mỗi email được phép vào một dòng trong `deploy/allowed-mails.txt`; cần `cloudflared` từ 2026.9.2.
  Thiếu một trong hai thì chỉ chạy trên máy. Địa chỉ tunnel đổi sau mỗi lần Start.
  Có hai địa chỉ: web (kèm xem trước bản nháp) và quản trị. Quản trị không gộp chung, vì HTML do editor tạo nằm
  trên trang web; chung địa chỉ thì một đoạn mã lọt bộ lọc sẽ dùng được phiên đăng nhập của admin. Khi mở tunnel, script tự kiểm người lạ bị chuyển sang trang đăng nhập Cloudflare, không thì đóng lại.
- Kiểm tra: `TEST_VIDEO=<tệp mp4 nhỏ> node bench/staging-check.mjs` (khi stack đang chạy) và `deploy/ci-local.sh` (thay GitHub Actions).

## Cần có

- Một máy chủ Linux có Docker, mở cổng 80 và 443, RAM từ 4 GB, đĩa từ 20 GB (ước lượng, chưa đo trên máy chủ).
- Quyền đọc repo này từ máy chủ (deploy key chỉ đọc).

## Lần đầu

1. Trên máy chủ: `git clone` repo, `cp deploy/.env.example deploy/.env`, điền đủ. Không có tên miền thì dùng `web.<IP gạch ngang>.sslip.io`, `admin.<…>`, `preview.<…>`.
2. Trên máy đang giữ nội dung: `deploy/export-data.sh m12_studio <thư-mục-var-studio> /tmp/dd-data`, rồi `scp` hai tệp lên máy chủ. Hai tệp có mã băm mật khẩu: không đưa vào git, xoá sau khi nạp.
3. Trên máy chủ: `deploy/import-data.sh <thư-mục-vừa-chép>`, rồi `deploy/deploy.sh`.
4. Đăng nhập app quản trị, **đổi mật khẩu mọi tài khoản** (đang là tài khoản thử), rồi bấm "Đăng website".

## Cập nhật và quay lại

- Cập nhật code: `deploy/deploy.sh` (bản mới không trả lời thì tự chạy lại bản trước).
- Quay lại code cũ: `deploy/deploy.sh <mã commit>`. Thay đổi cấu trúc database không tự lùi.
- Quay lại nội dung web: nút "Quay lại bản này" trong bảng "Đăng website" (giữ 5 bản gần nhất).

## Bảo vệ

- Web staging hỏi tên và mật khẩu chung. Cả ba địa chỉ đều chặn Google lập chỉ mục.
- Web không gắn analytics.
- Form liên hệ lưu vào database riêng của staging.

## PM sử dụng

1. Mở địa chỉ quản trị, đăng nhập bằng tài khoản được cấp riêng.
2. Cách dựng trang: xem `docs/THU-GRAPESJS-M12.md` (phần "Tạo trang mới" và bài 11 việc; bỏ qua các địa chỉ `localhost` trong đó).
3. Thứ tự: Lưu nháp → Xem trước → Lưu & duyệt đăng → "Đăng website".

## Còn thiếu

- CI trên GitHub chưa chạy được (tài khoản báo lỗi thanh toán). Chưa có triển khai tự động.
- Chưa có sao lưu tự động và giám sát.
- Link xem trước dùng một mã chung, không tự đổi: ai đã có link vẫn xem được. Đổi mã bằng cách xoá tệp `preview-token` trong volume `var`.
- 128 địa chỉ cũ chưa có trang: thẻ và chuyên mục blog, tuyển dụng, chính sách riêng tư, vài trang cũ lẻ.
