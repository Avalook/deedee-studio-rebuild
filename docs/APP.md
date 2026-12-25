# App DeeDee Studio

App trên Mac (chip Apple) và Windows 64-bit để sửa và đăng website. Không cần máy chủ, không cần Docker.

## Người dùng

**Cài lần đầu trên Windows**

1. Mở tệp `DeeDee-Studio-…-windows.exe`. App tự cài, không hỏi gì, xong thì tự mở.
2. Windows hiện bảng xanh "Windows protected your PC": bấm **More info**, rồi **Run anyway**. Lý do: app chưa mua chữ ký số.
3. Dán **mã kích hoạt** do người quản lý website đưa.

**Cài lần đầu trên Mac**

1. Mở tệp `DeeDee-Studio-….dmg`, kéo **DeeDee Studio** vào **Applications**.
2. Mở app. Mac báo chưa rõ nhà phát triển: vào **Cài đặt hệ thống → Quyền riêng tư & Bảo mật**, kéo xuống, bấm **Vẫn mở**. Chỉ làm một lần.
3. Dán **mã kích hoạt** do người quản lý website đưa. Lần đầu app tải nội dung về, mất vài phút.

**Hằng ngày**

| Muốn | Làm |
|---|---|
| Sửa bài, dự án, ảnh | Bấm mục tương ứng ở trang chính |
| Sửa bố cục trang | Bấm tên trang, kéo thả, **Lưu & duyệt đăng** |
| Xem trước | **Xem trước**, xong thì bản thử tự mở |
| Giữ một bản ngoài GitHub | Menu **DeeDee Studio → Lưu bản sao toàn bộ nội dung**: một tệp zip có mọi bài, ảnh, video |
| Đưa lên web | **Đăng website**. Khi khách thật sự thấy bản mới (thường 1–2 phút), chuông kêu và app báo "Web đã hiện bản mới". Đăng hỏng cũng báo |
| Lấy lại bản web cũ | Mở **Các lần đăng trước** ở cuối trang chính, bấm **Quay lại bản này** |

**Đăng một bài mới:** trong bài bấm **Duyệt để đăng**, về trang chính bấm **Đăng website**. Mục **Vừa sửa** ở trang chính cho biết bài còn nháp, chờ đăng hay đã trên web; có link **Xem trên web**. Dự án nằm ở thẻ theo ô **Loại** (Originals, Long-form, Short-form, Game).

**Ảnh iPhone (HEIC):** app tự đổi sang JPEG khi tải lên, bỏ luôn thông tin nơi chụp. Ảnh HEIC tải bằng bản 1.0.0 thì cần tải lại.

App tự cất nội dung lên kho riêng mỗi 10 phút, khi đăng và khi thoát. Mất mạng vẫn viết được; có mạng lại app cất tiếp. Khi chưa cất được, tên cửa sổ ghi "chưa cất được nội dung lên mạng" kèm giờ.

**Hai người cùng làm:** mỗi lần mở, app tự lấy bản mới nhất. Nếu hai máy sửa cùng lúc, app báo và hỏi dùng bản nào. App không gộp hai bản: bản không được chọn cất riêng trong kho, muốn lấy lại phải nhờ người quản lý. Vì vậy nên thống nhất mỗi lúc một người sửa.

**Chưa có trong app:** xem khách gửi form. Form trên web cần một dịch vụ luôn bật.

## Người quản lý

| | |
|---|---|
| Kho nội dung | repo **riêng tư**, ghi trong `desktop/config.json` (`contentRemote`): bài, bản nháp, ảnh |
| Web | nhánh `gh-pages` của repo web (`pagesRemote`), hiện ở `siteUrl` |
| Mã kích hoạt | GitHub → Settings → Developer settings → Fine-grained tokens. Chỉ chọn hai repo trên, quyền **Contents: Read and write**, đặt ngày hết hạn. Mỗi người một mã; ai nghỉ thì xoá mã của người đó |
| Cho Google tìm thấy | `"searchable": true` khi thay web thật |

Mã được mã hoá bằng Keychain của máy người dùng, không nằm trong app hay nhật ký. Khi app chạy, các tiến trình của app giữ mã trong bộ nhớ, nên chương trình khác chạy cùng tài khoản Mac đọc được. Vì vậy chỉ cấp mã cho hai repo này và luôn đặt ngày hết hạn.

**Lấy lại bản không được chọn:** mỗi bản là một nhánh `may-nay-<giờ UTC>` trong repo nội dung. Bản cũ hơn thì nằm trong lịch sử của nhánh `main`. Nội dung là tệp chữ trong `data/`, ảnh trong `media/`: mở nhánh đó trên GitHub để chép lại phần cần.

Giới hạn của GitHub Pages: cả web 1 GB (đang khoảng 280 MB), mỗi tệp 100 MB. App chặn trước và báo rõ.

**Địa chỉ của web cũ:** `services/publisher/old-addresses.json`. Mỗi lần đăng, mỗi địa chỉ trong đó được một trang nhỏ dẫn tới trang mới. Tên có dấu hai chấm thì trang 404 tự dẫn (Windows không tạo được thư mục tên như vậy).

Dữ liệu trên máy: Mac `~/Library/Application Support/DeeDee Studio`, Windows `%APPDATA%\DeeDee Studio`. Nhật ký: menu **DeeDee Studio → Mở thư mục nhật ký**.

## Lập trình viên

```
desktop/src/main.mjs      cửa sổ, menu, mở và thoát
desktop/src/engine.mjs    Postgres, trang quản trị, web trên máy, kho nội dung (chạy được không cần cửa sổ)
desktop/src/access.mjs    mã kích hoạt
services/publisher/content.mjs   cất và lấy nội dung, xử lý hai máy
services/publisher/pages.mjs     đổi địa chỉ, gửi web lên GitHub Pages trong một commit
```

Trang quản trị và phần dựng web là đúng code của bản chạy máy chủ; `DD_DESKTOP=1` bật phần riêng của app.

Đóng gói, cần Node 24.22.3 và pnpm 10.33.0 trên Mac chip Apple:

```bash
cd desktop && npm ci && npm run dist
```

Kiểm thử không đụng GitHub: hai repo giả nằm trên ổ đĩa. `DD_TEST_SEED` là một bản clone `--bare` của kho nội dung.

```bash
DD_TEST_SEED=/duong/dan/content.git bash desktop/test/all.sh /tmp/dd-app-test
```
