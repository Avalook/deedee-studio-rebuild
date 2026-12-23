# Chi phí hằng tháng và mức độ bị "khoá" vào nhà cung cấp

Ngày kiểm giá: **22/12/2026**. Người đọc: PM. Giá chưa gồm thuế. Trang giá được đọc bằng công cụ có tóm tắt tự động, nên **mở lại link trước khi mua**. Chưa đăng ký hay mua gì.

Quy đổi: 1 EUR = 1,0707 USD ([ECB](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-usd.en.html), tỷ giá ngày 21/12/2026).

## 0. Tóm tắt

| | Chi phí dịch vụ mỗi tháng | Công bảo trì (ước tính riêng) |
|---|---|---|
| **A. Một máy chủ (VPS) chạy tất cả** | khoảng **$35** | 4–8 giờ/tháng |
| **B. Ghép dịch vụ có người quản hộ** (Render + Cloudflare) | khoảng **$40–65** | 2–5 giờ/tháng |

- Cộng thêm tên miền khoảng 37.000đ/tháng (439.000đ/năm).
- Tiền công người kỹ thuật **lớn hơn nhiều** tiền máy.
- Đề xuất: **GO có điều kiện cho A**. Điều kiện ở mục 6.
- **B chưa chạy được với mã hiện tại**: bộ đăng bài đang dựng web và đổi "lối tắt" (symlink) ngay trên máy chạy CMS. Đưa web lên Cloudflare phải viết thêm mã.

## 1. Giả định

Chưa có số liệu truy cập thật của deedeestudio.net. Ba mức dưới đây là **giả định**, nên thay bằng số Google Analytics.

| Mức | Lượt ghé/tháng | Băng thông/tháng (giả định 5 MB mỗi lượt) | Nếu gấp đôi (10 MB) |
|---|---|---|---|
| Thấp | 3.000 | 15 GB | 30 GB |
| Vừa | 20.000 | 100 GB | 200 GB |
| Cao | 100.000 | 500 GB | 1 TB |

"5 MB mỗi lượt" chưa đo (riêng video đầu trang đã 7 MB).

Dung lượng, đo trên máy thử:

- Một bản web đã đăng: 255 MB, 4.400 file, trong đó ảnh và video 246 MB. 413 trang.
- Thư mục media của CMS: 213 MB. Bản gốc trong repo cũ khoảng 1,4 GB.
- Một bản sao lưu: 218 MB.
- Người biên tập: 2–3.

## 2. Phương án A: một VPS chạy tất cả

CMS, Postgres, bộ đăng bài, web tĩnh và dịch vụ form nằm cùng một máy ở Singapore.

| Hạng mục | Thấp và vừa | Cao | Nguồn (kiểm 22/12/2026) |
|---|---|---|---|
| VPS Hetzner CPX22 (2 nhân, 4 GB RAM, ổ 80 GB, 1 TB băng thông) | €26,99 | €26,99 | [Hetzner](https://www.hetzner.com/cloud/regular-performance/) |
| Địa chỉ IPv4 | €0,50 | €0,50 | [Hetzner](https://docs.hetzner.com/general/infrastructure-and-availability/ipv4-pricing/) |
| Sao lưu cả máy (20% giá máy) | €5,40 | €5,40 | [Hetzner](https://docs.hetzner.com/cloud/billing/faq/) |
| Bản sao lưu để ở nơi khác (Backblaze B2, 10 GB đầu miễn phí) | $0 | $0 | [Backblaze](https://www.backblaze.com/cloud-storage/pricing) |
| Giám sát web sống/chết (UptimeRobot, 5 phút/lần) | $0 | $0 | [UptimeRobot](https://uptimerobot.com/pricing/) |
| Phần mềm (Payload, Puck, Astro, Postgres) | $0 | $0 | mục 5 |
| **Tổng** | **≈ $35** | **≈ $35** | |

- **Nếu 4 GB RAM không đủ** (chưa thử dựng CMS trên máy 4 GB): CPX32 8 GB €49,49, tổng khoảng **$64**.
- Vượt 1 TB ở Singapore: trang Hetzner ghi €7,40 mỗi TB thêm.
- Lựa chọn thay thế: DigitalOcean 4 GB $24 + sao lưu hằng ngày 30% $7,20 = **$31,20**, kèm 4.000 GiB băng thông ([DigitalOcean](https://www.digitalocean.com/pricing/droplets)). Trang đó không xác nhận vùng Singapore và giá riêng theo vùng.
- 10 GB miễn phí của B2 đủ giữ khoảng 30 bản sao lưu hằng ngày (≈ 6,5 GB). Giữ 90 bản thì tốn dưới $1/tháng.

## 3. Phương án B: ghép dịch vụ

Web công khai và media trên Cloudflare; CMS, database, form trên Render.

| Hạng mục | Mỗi tháng | Nguồn (kiểm 22/12/2026) |
|---|---|---|
| Web tĩnh trên Cloudflare Workers (file tĩnh miễn phí, không giới hạn lượt) | $0 ở cả ba mức | [Cloudflare](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| Media trên R2 (10 GB đầu miễn phí, không tính phí tải ra) | $0 | [R2](https://developers.cloudflare.com/r2/pricing/) |
| CMS: Render web 1 CPU, 2 GB | $25 | [Render](https://render.com/pricing) |
| Ổ đĩa 5 GB ($0,25/GB) | $1,25 | như trên |
| Postgres Render 256 MB + 1 GB lưu trữ ($0,30/GB) | $6,30 | như trên |
| Dịch vụ form: Render web 512 MB | $7 | như trên |
| Sao lưu ngoài và giám sát | $0 | như mục 2 |
| **Tổng, gói Hobby** | **≈ $40** | |
| **Tổng, gói Pro (+$25, dành cho dùng thật)** | **≈ $65** | |

Lưu ý:

- Gói Hobby chỉ kèm 5 GB băng thông, vượt tính $0,15/GB. Web công khai ở Cloudflare nên phần này chỉ phục vụ người biên tập.
- Giới hạn Cloudflare miễn phí: 20.000 file, mỗi file tối đa 25 MiB ([nguồn](https://developers.cloudflare.com/workers/platform/limits/)). Bản web hiện tại lọt. **Hai video gốc trên web cũ nặng khoảng 43 MB và 44 MB sẽ không lọt**: phải nén hoặc để trên R2.
- Gắn tên miền vào Cloudflare cần tên miền là "zone" đang hoạt động trên Cloudflare ([nguồn](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)), thực tế là **đổi nameserver**. Email công ty đi chung vùng DNS này.
- Chạy thử dựng web trên máy 2 GB: **chưa kiểm**.
- Database rẻ hơn: Neon có gói miễn phí (1 GB), gói trả theo dùng $0,106 mỗi giờ tính toán và $0,35/GB ([Neon](https://neon.com/pricing.md)).
- Nếu form chuyển sang Supabase: Pro từ $25, có sao lưu hằng ngày; gói Free bị tạm dừng sau 1 tuần không hoạt động và không có sao lưu ([Supabase](https://supabase.com/pricing)).

**Phương án lai** (CMS trên VPS như A, web công khai trên Cloudflare): vẫn khoảng $35, khách xem nhanh và chịu tải tốt hơn, nhưng cũng cần viết thêm mã đăng bài và đổi nameserver.

## 4. Tên miền, email, công bảo trì

**Tên miền.** Gia hạn .net tại PA Vietnam: **439.000đ/năm** ([PA Vietnam](https://www.pavietnam.vn/en/bang-gia-ten-mien.html), 22/12/2026). Trang không nói rõ đã gồm VAT chưa. Đây là khoản đang trả, không phải khoản mới.

**Email.** Không đổi. DNS hiện trỏ thư về Google Workspace (theo khảo sát trước). Chi phí Workspace giữ nguyên nên không tính ở đây. Khi đổi DNS phải chép đủ bản ghi MX, SPF, TXT, nếu không sẽ mất thư.

**Email do web tự gửi: chưa có trong POC.** Dịch vụ form mới chỉ lưu vào database, không báo cho ai. Cũng chưa thấy cấu hình gửi thư quên mật khẩu cho CMS. Cần thêm một dịch vụ gửi thư; giá **chưa kiểm**.

**Công bảo trì (khoản riêng, là ƯỚC TÍNH, không phải giá niêm yết).** Đơn giá giả định $20–40/giờ, chưa khảo sát thị trường.

| | Việc hằng tháng | Giờ | Tiền |
|---|---|---|---|
| A | Vá hệ điều hành, Docker, Postgres, Node, thư viện; kiểm sao lưu; dọn ổ đĩa; xử lý sự cố | 4–8 | $80–320 |
| B | Cập nhật thư viện; kiểm sao lưu; theo dõi hoá đơn | 2–5 | $40–200 |

Chưa gồm: công cài đặt ban đầu, chuyển nội dung, nâng Payload lên đời mới, làm khối mới. Nên diễn tập khôi phục mỗi quý.

## 5. Bị khoá đến mức nào

| Thành phần | Giấy phép | Rời đi thì còn giữ gì | Công thay thế |
|---|---|---|---|
| **Payload** (CMS) | [MIT](https://raw.githubusercontent.com/payloadcms/payload/main/LICENSE.md) | Database, file media, mã của mình | **Lớn**: dựng lại màn quản trị, phân quyền, nháp, lịch sử, API đăng bài |
| **Puck** (kéo thả) | [MIT](https://raw.githubusercontent.com/puckeditor/puck/main/LICENSE) | Bố cục dạng JSON, các khối React của mình | **Lớn**: viết lại trình chỉnh sửa và bộ chuyển đổi bố cục. Puck đang 0.x, có thể đổi cách dùng giữa các bản |
| **Astro** (dựng web) | [MIT](https://raw.githubusercontent.com/withastro/astro/main/LICENSE) | Web đã dựng là file HTML, chạy ở bất kỳ đâu | **Vừa**: viết lại lớp trang; các khối React dùng lại được |
| **Postgres** | [PostgreSQL License](https://www.postgresql.org/about/licence/) | Toàn bộ dữ liệu, chuyển sang Postgres khác bằng bản dump | **Nhỏ** nếu vẫn là Postgres |
| **Hetzner / DigitalOcean** | Dịch vụ trả phí | Mọi thứ, nếu có bản sao lưu ở ngoài | **Nhỏ**: thuê máy khác, khôi phục |
| **Render** | Dịch vụ trả phí | Mã, dump database, file trên ổ (phải tự tải về) | **Nhỏ đến vừa** |
| **Cloudflare** (web, R2, DNS) | Dịch vụ trả phí | File web và media (R2 không tính phí tải ra) | **Nhỏ**; riêng đổi DNS phải cẩn thận vì email |

Công: nhỏ = vài ngày, vừa = 1–3 tuần, lớn = từ 1 tháng. Đây là **phán đoán**, chưa làm thử.

### File xuất dữ liệu cho được những gì

`node scripts/export.mjs` tạo `snapshot.json` và thư mục `media/`. Cần CMS đang chạy và quyền admin. Căn cứ: đọc `scripts/export.mjs`, `apps/cms/src/lib/snapshot.ts`, `packages/ui/src/types.ts`; **lần này không chạy thử**.

**Mang đi được (JSON và file thường, hệ thống nào cũng đọc được):**

- Dự án, bài viết: tiêu đề, đường dẫn, tóm tắt, ảnh bìa, bộ ảnh, ngày, phân loại, thứ tự, nổi bật, link trailer, SEO, hai ngôn ngữ.
- Nội dung bài: danh sách khối đơn giản (tiêu đề, đoạn văn, danh sách, ảnh, video nhúng).
- Lời khen khách hàng, đối tác.
- Cài đặt: tên web, logo, menu, nút kêu gọi, chân trang, mạng xã hội, màu và font.
- Media đang được dùng: file ảnh/video, các cỡ ảnh, chữ mô tả.

**Đọc được nhưng phải làm lại (riêng của Puck):**

- `pages[].layout`: cây khối gồm tên khối và thuộc tính. Tên như `Hero`, `ProjectGrid`, `Section`, `Grid`, `Canvas` chỉ có nghĩa khi đi kèm mã trong `packages/ui`. Công cụ khác không tự hiển thị được.
- Giữ `packages/ui` thì vẫn hiển thị được bằng React và thư viện Puck mà không cần Payload.

**KHÔNG có trong file xuất:**

- Lịch sử phiên bản và các bản đã đăng.
- Tài khoản, vai trò.
- Mẫu bố cục đã lưu.
- Dữ liệu khách gửi qua form.
- Ảnh/video trong thư viện mà chưa trang nào dùng.
- Bản nháp (mặc định chỉ xuất bản đã đăng; thêm `--draft` để lấy bản mới nhất).

Muốn giữ đủ mọi thứ thì dùng `scripts/backup.sh` (dump hai database + toàn bộ media). Bản đó đầy đủ nhưng theo cấu trúc của Payload. **Chưa có công cụ nhập `snapshot.json` vào hệ thống khác.**

## 6. GO / GO CÓ ĐIỀU KIỆN / NO-GO

| Quyết định | Kết luận | Lý do một dòng |
|---|---|---|
| A: một VPS (Hetzner Singapore) | **GO CÓ ĐIỀU KIỆN** | Rẻ và khớp mã hiện có, nhưng cần người trực kỹ thuật và các việc bên dưới. |
| A thay bằng DigitalOcean | **GO CÓ ĐIỀU KIỆN** | Giá tương đương; phải xác nhận vùng Singapore. |
| B: Render + Cloudflare | **NO-GO lúc này** | Bộ đăng bài chưa biết đẩy web lên Cloudflare, và đắt hơn. |
| Lai: VPS cho CMS, Cloudflare cho web | **GO CÓ ĐIỀU KIỆN (giai đoạn sau)** | Đáng làm khi truy cập cao, sau khi viết mã đăng và chuyển DNS an toàn. |
| Payload | **GO CÓ ĐIỀU KIỆN** | Mở và tự chủ dữ liệu; phải ghim phiên bản và có kế hoạch nâng cấp. |
| Puck | **GO CÓ ĐIỀU KIỆN** | Mở, nhưng chưa tới 1.0 và PM cần tự thử trước khi chốt. |
| Astro | **GO** | Web là file tĩnh, CMS tắt web vẫn chạy (đã kiểm trong bài nghiệm thu của POC). |
| Postgres | **GO** | Chuẩn phổ biến, ít bị khoá nhất. |
| Cloudflare R2 | **CHƯA CẦN** | Media mới khoảng 0,25 GB, để trên đĩa là đủ. |
| Backblaze B2 cho sao lưu ngoài | **GO** | Trong mức miễn phí. |
| UptimeRobot miễn phí | **GO** | Trang giá ghi được dùng cho dự án thương mại. |

**Điều kiện trước khi chạy thật (phương án A):**

1. Có người cụ thể nhận việc bảo trì hằng tháng.
2. **Tự xoá bản đăng cũ.** Hiện mỗi lần đăng tạo thêm một bản khoảng 255 MB và mã không xoá. Máy thử đang có 20 bản. Trên Linux thường, 200 lần đăng ≈ 50 GB, đủ làm đầy ổ 80 GB.
3. Lịch sao lưu tự động hằng ngày, gửi ra ngoài máy (script hiện chỉ chạy tay, lưu cùng máy), và diễn tập khôi phục một lần.
4. Email báo khi có khách gửi form.
5. HTTPS, mật khẩu và khoá mới cho môi trường thật.
6. Thử dựng và đăng trên đúng cỡ máy định thuê.

## 7. Chưa xác minh

- Lượt truy cập thật và dung lượng mỗi lượt.
- CMS và việc dựng web có chạy ổn trên 2–4 GB RAM không.
- Vùng Singapore của DigitalOcean; giá PA Vietnam đã gồm VAT chưa.
- Giá dịch vụ gửi email; đơn giá người bảo trì.
- Điều khoản sử dụng của Cloudflare với video dung lượng lớn.
