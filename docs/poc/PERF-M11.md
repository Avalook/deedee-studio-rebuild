# M1.1: hiệu năng, thí nghiệm đối chứng 2x2

Đo ngày 22–23/12/2026 trên một máy, Chrome thật, giả lập điện thoại (390×844, Slow 4G, CPU chậm 4 lần), lần mở đầu không cache. Script: `bench/perf4.mjs`. Số liệu: `docs/evidence/perf-m11/`.

## Nói ngắn gọn

1. **Video nền "chậm đi" 4,6 → 8,1 giây là do cách đo của M1, không phải web mới chậm hơn web thật.** Máy đo M1 phát bằng HTTP/1.1. Khi đo lại bằng HTTP/2 (kiểu máy chủ thật thường dùng), web cũ cần **30,7 giây** mới có khung hình đầu (web thật đo ở M1: 30,0 giây), web mới cần **6,8 giây**. [đo được]
2. Web mới vẫn làm chưa tốt một chỗ: video phải **xếp hàng sau khoảng 28 ảnh**. Thêm một đoạn script nhỏ ngay sau thẻ video giảm 8,1 → 3,5 giây (HTTP/1.1) và 6,8 → 6,2 giây (HTTP/2). [đo được]
3. **Phần lớn lợi ích về dung lượng đến từ nén ảnh/video**, việc này làm được cả trên web cũ. Kiến trúc mới đem lại lợi ích riêng rõ nhất ở: chữ và khung trang hiện sớm (trang chủ, bài viết, Chivalware), và trang Dự án, Chivalware khi cùng dùng media đã nén. [đo được]
4. Kiến trúc mới **mà không nén media thì tệ hơn** ở video trang chủ (56 giây) và LCP trang Chivalware. Hai việc phải đi cùng nhau. [đo được]
5. Hai điểm kém khác: FCP trang Dự án là do một tệp CSS chặn hiển thị (nhúng CSS vào HTML: 1,4 → 0,7 giây). CLS Chivalware là do đổi phông chữ làm đoạn văn xuống thêm một dòng. [đo được]

## Cách làm

Bốn trường hợp: {web cũ (bản chép), web mới (bản build M1)} × {media gốc, media đã nén}.

- Trong cùng một web, **HTML, CSS, JS và URL giữ nguyên**, chỉ đổi nội dung tệp ảnh/video mà máy chủ trả về.
- Cả bốn dùng cùng một máy chủ (hành vi giống `services/static/server.mjs`: nén br, cùng header cache), cùng cấu hình bóp mạng, chặn mọi kết nối ra ngoài máy.
- 5 vòng, xoay thứ tự mỗi vòng. HTTP/2: 3 vòng (chứng chỉ tự ký).
- Kiểm tra máy đo: web cũ + media gốc ra 4,54 giây, khớp M1 (4,56).

**Không giữ bằng nhau được:**

- Web cũ gửi nhiều yêu cầu hơn và xin tệp khác (trang chủ 136 so với 47). Đây là khác biệt của frontend, nên nằm trong "tác động kiến trúc".
- Web cũ + nén: 37 tệp dùng bản nén của M1, 129 tệp nén thêm ở đây (WebP q80 rộng tối đa 1600 px), 48 tệp giữ nguyên (không nén được hoặc nén ra lớn hơn).
- Web mới + gốc: tìm bản gốc theo mã tệp, riêng 19 tệp đổi tên được ghép bằng so hình (chưa soát bằng mắt). 23 tệp (258 KB trên 7,5 MB) không có bản gốc, giữ bản nén.
- Poster video: web cũ không có. Bản "gốc" là khung hình 1920 px dạng PNG (678 KB), nặng hơn một JPEG bình thường.
- Video đã nén là 720p 0,73 Mbps, **bỏ âm thanh**; gốc là 1080p 4,6 Mbps.
- Phần tử LCP trang chủ khác nhau: web cũ là video, web mới là dòng tiêu đề. So LCP trang chủ giữa hai web không cùng loại; nên nhìn cột "khung hình video đầu".
- Web mới chưa đầy đủ tính năng như web thật (xem `LIMITATIONS.md`).

## Kết quả HTTP/1.1 (trung vị 5 lần, giây; trong ngoặc là thấp nhất–cao nhất) [đo được]

| Trang, chỉ số | Cũ + gốc | Cũ + nén | Mới + gốc | Mới + nén |
|---|---|---|---|---|
| Chủ, video | 4,54 (4,53–4,55) | 2,17 (2,17–2,20) | 56,58 (56,57–56,58) | 8,03 (7,72–8,08) |
| Chủ, LCP | 4,55 | 2,18 | 1,47 (1,46–1,59) | 1,43 |
| Chủ, FCP | 1,73 | 1,74 | 1,47 | 1,43 |
| Chủ, MB tải | 17,1 | 6,1 | 10,8 | 1,8 |
| Dự án, LCP | 13,50 (10,89–24,84) | 6,49 (5,56–6,90) | 8,81 | 3,74 |
| Dự án, FCP | 0,96 | 0,96 | 1,45 | 1,42 |
| Dự án, CLS | 0,081 | 0,081 | 0,002 | 0,002 |
| Chivalware, LCP | 6,48 | 5,68 | 8,64 | 3,36 (2,44–3,38) |
| Chivalware, CLS | 0,037 | 0,037 | 0,086 | 0,086 |
| Bài viết, LCP | 4,41 | 4,38 | 1,36 | 1,34 |

Khoảng thấp–cao không ghi thì lệch dưới 0,2 giây. MB tải là trong cửa sổ đo (đến sự kiện load, tối đa 90 giây, cộng 10 giây).

## Kết quả HTTP/2 (trung vị 3 lần, giây) [đo được]

| Trang, chỉ số | Cũ + gốc | Cũ + nén | Mới + gốc | Mới + nén |
|---|---|---|---|---|
| Chủ, video | 30,70 | 12,44 | 56,56 | 6,78 |
| Chủ, FCP | 1,74 | 1,73 | 1,46 | 1,43 |
| Dự án, LCP | 38,27 | 4,28 | 6,23 | 1,76 |
| Dự án, FCP | 0,96 | 0,94 | 1,82 | 1,76 |
| Chivalware, LCP | 9,17 | 6,41 | 8,63 | 3,56 |

## Tách tác động (giây, âm là nhanh hơn)

"Media" = nén trừ gốc. "Kiến trúc" = mới trừ cũ. Hai cột kiến trúc khác nhau chính là phần **tương tác**.

| Chỉ số | Media trên web cũ | Media trên web mới | Kiến trúc, media gốc | Kiến trúc, media nén |
|---|---|---|---|---|
| Video trang chủ, H1 | −2,4 | −48,6 | **+52,0** | **+5,9** |
| Video trang chủ, H2 | −18,3 | −49,8 | **+25,9** | **−5,7** |
| LCP Dự án, H1 | −7,0 | −5,1 | −4,7 | −2,8 |
| LCP Dự án, H2 | −34,0 | −4,5 | −32,0 | −2,5 |
| LCP Chivalware, H1 | −0,8 | −5,3 | +2,2 | −2,3 |
| LCP Chivalware, H2 | −2,8 | −5,1 | −0,5 | −2,9 |
| LCP bài viết, H1 | −0,0 | −0,0 | −3,1 | −3,0 |

Tương tác rất lớn, nên **không cộng hai tác động lại được**, và không nên quy một con số "nhờ kiến trúc" hay "nhờ nén" cho cả site.

## Vì sao video chậm

Bằng chứng trên trang chủ, mới + nén, HTTP/1.1:

- [đọc code] `packages/ui/src/client.ts` gán `src` cho video chỉ sau sự kiện `load`.
- [đo được] `load` ở 3,84 giây; `src` được gán và yêu cầu video phát đi ở 3,85 giây; **byte đầu tiên tới 7,63 giây**; khung hình đầu 8,07 giây.
- [đo được] Lúc yêu cầu video phát đi, 28 ảnh đã gửi trước đó chưa tải xong; các ảnh cuối xong ở khoảng 7,0–7,7 giây, đúng lúc video nhận byte đầu.
- [đoán, khớp số liệu] HTTP/1.1 chỉ có 6 kết nối; video mức ưu tiên thấp nên đợi đến lượt.
- **Chỉ bỏ việc đợi `load` không có tác dụng** (8,08 → 8,07): module JS vẫn chạy sau khi ảnh đã vào hàng. [đo được]
- Không phải nguyên nhân: vị trí `moov` (nằm đầu tệp ở cả hai, 28 KB), bitrate hay độ phân giải (video mới nhẹ hơn 6 lần). [đo được bằng ffprobe]

Web cũ nhanh ở HTTP/1.1 vì `src` có sẵn trong HTML nên video giành được kết nối sớm. Kết quả này **rất mong manh**: khi máy chủ thử nghiệm đầu tiên của tôi trả tệp theo thứ tự hơi khác, web cũ từ 4,5 thành 11,4 giây. [đo được]

## Thử sửa (trên bản sao của bản build, chưa sửa mã nguồn) [đo được]

Trang chủ, mới + nén:

| Cách | FCP | LCP | Video H1 | Video H2 |
|---|---|---|---|---|
| Hiện tại | 1,45 | 1,45 | 8,08 | 6,78 |
| Gán video ngay khi JS chạy | 1,44 | 1,44 | 8,07 | chưa đo |
| **Script ngay sau thẻ video** | 1,40 | 1,44 | **3,52** | 6,20 |
| Nhúng CSS vào HTML | **0,72** | 0,72 | 7,28 | chưa đo |
| **Cả hai** | **0,71** | 0,74 | **2,82** (2,81–4,08) | **5,70** |

Trên HTTP/2 lợi ích nhỏ hơn vì mọi tệp chia nhau băng thông cùng lúc. Giảm thêm nữa cần giảm số byte tải cùng lúc (ảnh thu nhỏ, logo đối tác) hoặc video riêng nhẹ hơn cho điện thoại. [đoán, chưa thử]

## FCP trang Dự án

- [đo được] HTML về ở khoảng 0,6 giây; trang phải chờ tệp CSS (15 KB nén) về ở 1,36 giây rồi mới vẽ. Web cũ có CSS ngay trong HTML.
- [đo được] Nhúng CSS: Dự án 1,42 → 0,70 (H2: 1,76 → 0,69); Chivalware 1,32 → 0,70, LCP 3,36 → 1,92 (H2: 3,56 → 3,01).
- Đánh đổi: mỗi trang HTML nặng thêm khoảng 15 KB nén, và lần mở trang thứ hai không dùng lại được CSS từ cache. Chưa đo lần mở thứ hai.

## CLS trang Chivalware

- [đo được] Cú xô ở khoảng 3,05 giây, lúc phông web về. Đoạn mô tả dự án cao 242 px với phông dự phòng, 261 px với Graphit (thêm một dòng).
- [đo được] Chẩn đoán `font-display: optional`: CLS 0,086 → 0,000. Xác nhận nguyên nhân là đổi phông.
- [đo được] **Không hiệu quả:** phông dự phòng chỉnh `size-adjust: 102%` (CLS 0,099, tệ hơn); preload phông (CLS vẫn 0,086, FCP chậm thêm 0,35 giây).
- Đề xuất: **giữ nguyên** (0,086 dưới ngưỡng "tốt" 0,1). Nếu muốn 0 thì dùng `optional`, đổi lại khách mạng chậm có thể thấy phông dự phòng ở lần mở đầu. Đây là thay đổi giao diện, cần PM đồng ý.

## Đề xuất sửa

**1. `packages/ui/src/blocks/media.tsx`, sau dòng 37** (chỉ video hero, tức `eager`):

```tsx
{video && eager ? (
  <script dangerouslySetInnerHTML={{ __html:
    "if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&navigator.connection?.saveData!==true){const v=document.currentScript.previousElementSibling;v.src=v.dataset.src;v.preload='auto';v.muted=true;v.play().catch(()=>{})}"
  }} />
) : null}
```

`client.ts` không cần đổi (nó bỏ qua video đã có `src`). Nếu sau này bật CSP thì phải cho phép đoạn script này.

**2. `apps/web/astro.config.mjs`, dòng `build:`**

```js
build: { format: 'directory', assets: '_assets', inlineStylesheets: 'always' },
```

Sau khi sửa phải build lại và đo lại: ở đây tôi mới vá HTML đã build, chưa build bằng hai thay đổi này.

## Đã áp vào mã M1.1 và đo lại trên bản build thật [đo được]

Cả hai đề xuất đã nằm trong mã. Trang chủ, mới + nén, sau khi đăng lại:

| Giao thức | FCP | LCP | Khung video đầu |
|---|---|---|---|
| HTTP/1.1 (5 lần) | 0,70 | 0,74 | **2,86** |
| HTTP/2 (3 lần) | 0,74 | 0,74 | **5,70** |

Số liệu: `evidence/perf-m11/m11-built-h1.json`, `m11-built-h2.json`. Nút tạm dừng và chế độ giảm chuyển động: `bench/video-check.mjs`. Các bảng phía trên là bản **trước** khi sửa.

## Chưa kiểm

- Thiết bị thật, mạng thật, CDN thật (CDN có thể ưu tiên luồng HTTP/2 khác máy chủ Node).
- Máy bàn, lần mở có cache, INP.
- Nút tạm dừng video và chế độ giảm chuyển động sau khi thêm script; hiển thị script trong trình soạn Puck.
- Giao diện sau khi nhúng CSS (chưa so ảnh chụp).
- Máy đo không rảnh hoàn toàn (trưởng nhóm chạy việc khác; tải trung bình khoảng 3 trên 12 nhân). Đã xen kẽ các trường hợp; độ lệch giữa các lần nhỏ.

## Chạy lại

```bash
export PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH"
cd /Users/quangdang/Projects/deedee-rebuild-poc-m11
export WORK="$HOME/.cache/deedee-perf4" && mkdir -p "$WORK/new-site"
cp -R /Users/quangdang/Projects/deedee-rebuild-poc/var/current/. "$WORK/new-site"
node bench/perf4.mjs discover && node bench/perf4.mjs prepare
node bench/perf4.mjs run                       # ma trận 2x2; H2=1 để đo HTTP/2
node bench/perf4.mjs metrics                   # ra SIZE_ADJUST
SIZE_ADJUST=102% node bench/perf4.mjs variants
EXTRA_CASES="$WORK/variants.json" CASES=new-opt,fix-inline-script PAGES=home node bench/perf4.mjs run
```

Cần `ffmpeg`, `ffprobe`, `cwebp`.
