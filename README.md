# DeeDee rebuild — POC M1

Bản thử nghiệm chạy **chỉ trên máy này**: Payload 3.97 (quản trị) + Puck 0.24.3 (kéo thả) + Astro 7 (web tĩnh) + dịch vụ form riêng. Không đụng web thật, không push GitHub, không dùng khoá production.

## Mở dùng (cho Tuyền và PM)

Cần Docker đang chạy. Trong Terminal:

```bash
cd ~/Projects/deedee-rebuild-poc && scripts/dev.sh start
```

| Việc | Địa chỉ |
|---|---|
| Trang quản trị | http://localhost:3400/admin |
| Website đã đăng | http://localhost:4400/ |
| Bản xem trước | bấm "Xem trước" trong trang quản trị |

Tài khoản (admin, editor, designer) nằm trong `var/ACCOUNTS.local.txt`, chỉ có trên máy này.

Dừng:

```bash
cd ~/Projects/deedee-rebuild-poc && scripts/dev.sh stop
```

## Làm thử 5 việc

1. **Sửa dự án:** Quản trị → Dự án → CHIVALWARE → đổi ảnh bìa → *Publish changes* → nút **Đăng website**. Ảnh đổi ở trang chủ, danh sách và chi tiết.
2. **Sửa bố cục:** Quản trị → Trang → chọn trang → **Mở trình chỉnh sửa**. Kéo khối từ cột trái, sửa thuộc tính ở cột phải.
3. **Trang mới:** trong trình chỉnh sửa bấm **Trang mới**.
4. **Đăng:** **Lưu nháp** → **Duyệt đăng** → về Quản trị bấm **Đăng website**.
5. **Quay lại:** bảng đăng bài trong Quản trị → chọn bản cũ → Quay lại.

Góc trên trang quản trị có ô **Locale** và nó nhớ lần chọn trước. Ô tiêu đề trống thường là do đang ở English. Bài mới phải tạo ở Tiếng Việt.

Xem form khách đã gửi (chưa có màn hình quản trị):

```bash
docker exec deedee_poc_db psql -U poc -d deedee_forms -c "select created_at, form, fields from form_submissions order by created_at desc limit 20"
```

Form chặn quá 5 lần gửi trong 10 phút từ một máy.

## Cài lại từ đầu

```bash
export PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH"
pnpm install
docker run -d --name deedee_poc_db -e POSTGRES_PASSWORD=poc_local_only -e POSTGRES_USER=poc -e POSTGRES_DB=deedee_poc -p 127.0.0.1:55910:5432 -v deedee_poc_pg:/var/lib/postgresql/data postgres:17
node apps/web/scripts/build-fixture.mjs
scripts/dev.sh start --build
node scripts/seed.mjs
```

`apps/cms/.env` cần `DATABASE_URL` và `PAYLOAD_SECRET` (xem `apps/cms/.env.example`). `build-fixture.mjs` đọc hai thư mục nguồn chỉ có trên máy này (bản clone production và bản demo); `apps/web/fixtures/snapshot.json` đã có sẵn, còn media nằm trong `var/fixture-media/` (không vào Git).

Môi trường đã chạy: macOS (Darwin 27.2), Node 24.22.3, pnpm 10.33.0, Docker 29.4.3, Postgres 17, Google Chrome.

## Kiểm thử

| Lệnh | Kiểm gì |
|---|---|
| `node bench/acceptance.mjs <thư-mục-kết-quả> <thư-mục-tạm>` | 12 tình huống xuất bản |
| `node bench/editor-ui.mjs <thư-mục-kết-quả>` | Kéo thả thật trong trình chỉnh sửa, có quay video |
| `node bench/perf.mjs <config.json> <out.json>` | Đo tốc độ |
| `node bench/shots.mjs <config.json> <thư-mục>` | Ảnh đối chiếu nhiều khổ màn hình |
| `node bench/parity.mjs <thư-mục> [trang,…] [bề-ngang,…]` | Ảnh web cũ và web mới cạnh nhau, tràn ngang, ảnh vỡ, lỗi JavaScript |
| `node bench/parity-text.mjs <đường-dẫn> [bề-ngang]` | Vị trí và kiểu của từng dòng chữ so với web cũ |
| `node bench/effects.mjs` | 16 hiệu ứng và thao tác: dải chạy, rê chuột, tab, số trang, phóng ảnh, menu… |
| `scripts/backup.sh`, `scripts/restore.sh`, `node scripts/export.mjs` | Sao lưu, khôi phục, xuất dữ liệu |

## Tài liệu

`docs/BAO-CAO-M1.html` (tổng hợp) · `docs/ARCHITECTURE.md` · `docs/DATA-MODEL.md` · `docs/EDITING-CAPABILITIES.md` · `docs/PERFORMANCE.md` · `docs/SPIKES.md` · `docs/COSTS-AND-LOCKIN.md` · `docs/LIMITATIONS.md`
