# Thử nghiệm so sánh (spikes), 22/12/2026

Nhãn dùng trong tài liệu: **[đo]** đã chạy trên máy này · **[tài liệu]** đọc ở nguồn chính thức · **[chưa kiểm]**.

## Kết luận ngắn

1. **Trang công khai: giữ Astro.** Cùng một trang, khách tải ít hơn Next.js (App Router) rất nhiều, mà component Puck dùng chung không phải sửa.
2. **Trình sửa trang: chưa nên chốt Puck** nếu yêu cầu thật là "kéo tự do, đổi cỡ, chồng chữ lên ảnh, xếp lớp". GrapesJS làm được những việc đó trong thử nghiệm. Puck thì tôi **chưa thử**; tài liệu chính thức chỉ nói tới kéo-thả trong bố cục flex/grid. Đây là chỗ tôi có thể không đồng ý với phương án chính.
3. GrapesJS không miễn phí công sức: phải tự làm khối, bảng thuộc tính, lưu trữ, đăng nhập, thư viện ảnh; và có lỗi gắn dữ liệu (mục B).

## Bảng so sánh

| Tiêu chí | Payload + Puck + Astro | Payload + Puck + Next.js | GrapesJS core 0.23.9 | WordPress + Bricks |
|---|---|---|---|---|
| JS khách tải (gzip) | 0 B [đo] | 135 KB (App Router) / 0 B (Pages Router tắt JS) [đo] | HTML + CSS thuần, không JS trong trang mẫu [đo] | [chưa kiểm] |
| Dùng lại component React của trình sửa | Có, nguyên file [đo] | Có, nguyên file [đo] | Không: GrapesJS không dùng component React, phải định nghĩa lại khối [đo] | Không [chưa kiểm] |
| Kéo tự do, đổi cỡ, xếp lớp | [chưa kiểm] | [chưa kiểm] | Có [đo] | Có chỉnh vị trí/lớp [chưa kiểm] |
| Kiểu riêng theo desktop/tablet/mobile | Do khối tự viết [chưa kiểm] | như cột trái | Có sẵn [đo] | Có breakpoint sẵn [tài liệu] |
| Gắn khối với dữ liệu theo ID | Do ta viết qua `metadata` [chưa kiểm] | như cột trái | Có, nhưng lỗi khi mở lại [đo] | Dynamic data sẵn [tài liệu] |
| Quản trị, đăng nhập, ảnh, bản nháp | Payload [chưa kiểm ở spike này] | như cột trái | Tự làm [đo: core không có khối nào; phần còn lại chưa kiểm] | Sẵn của WordPress [chưa kiểm] |
| Giấy phép, chi phí | Payload, Puck, Astro mã mở; Puck MIT [tài liệu] | như cột trái | BSD-3-Clause [đo: `package.json`] | Bricks trả phí: 79/149/249 USD/năm hoặc 599 USD trọn đời [tài liệu] |

## A. Next.js so với Astro

Trang thử: hero, lưới 12 thẻ, 20 đoạn chữ. Một file khối [blocks.tsx](../spikes/renderer/shared/blocks.tsx) và một file CSS dùng chung cho cả ba bản. Khác biệt duy nhất: App Router phải import `Render` từ `@puckeditor/core/rsc`. Next 16.4.6, Astro 7.5.3, Puck 0.24.3, React 19.2.9.

| [đo] | Next App Router (export) | Next Pages Router (`unstable_runtimeJS:false`) | Astro, không client JS |
|---|---|---|---|
| HTML gzip | 2 718 B | 642 B | 806 B (CSS nhúng trong HTML) |
| CSS gzip | 263 B | 263 B | 0 (file rời) |
| JS gzip | 135 121 B, 5 file | 0 | 0 |
| Số request (gồm 1 ảnh mẫu) | 8 | 3 | 2 |
| Build 10 trang (trung vị 3 lần, đã xoá cache) | 2,32 s | 1,56 s | 0,47 s |
| Build 500 trang | 2,71 s | 1,72 s | 0,87 s |
| Sửa 1 trang trong 500: số file đầu ra đổi | 2 509 / 2 516 (4 nếu cố định build ID) | 505 / 1 026 | 1 / 501 |

Giới hạn của số đo: trang rất nhẹ, không có ảnh thật; máy đang chạy việc của hai agent khác cùng lúc. Thời gian build của site thật sẽ khác.

**Astro có build tăng dần không?** [đo]
- Mặc định: **không**. Mọi trang được render lại, chỉ là file kết quả giống hệt nên chỉ 1 file khác.
- Cờ thử nghiệm `experimental.incrementalBuild` ([tài liệu](https://docs.astro.build/en/reference/experimental-flags/incremental-build/)) cùng `cacheKey` cho từng trang: trong 5 000 trang, **4 998 trang được chép lại** ("restored"), chỉ 2 trang render lại (trang vừa sửa và trang vừa trả về như cũ).
- Lợi ích thời gian ở đây nhỏ: sửa 1 trang trong 5 000 mất 2,99 s so với 3,51 s khi build đủ. Khối càng nặng thì lợi càng nhiều [chưa kiểm]. Cờ còn thử nghiệm, chưa nên dựa vào.
- Sửa code khối hoặc cấu hình thì render lại toàn bộ [tài liệu].

**Next.js bỏ được gì, tốn gì?**
- Bỏ được (nếu trang công khai chạy chung với CMS bằng SSG/ISR, không export): app thứ hai `apps/web`, bước xuất snapshot, bước publisher build lại cả site. Next có ISR và làm mới theo yêu cầu [tài liệu](https://nextjs.org/docs/app/guides/incremental-static-regeneration), [chưa kiểm].
- Tốn: khách tải thêm khoảng 135 KB JS nén (App Router); trang công khai phụ thuộc tiến trình Node và CMS đang chạy; bản phát hành không còn là một thư mục tĩnh để đổi symlink và quay lui.
- Nếu vẫn dùng `output: 'export'` thì không có ISR ([tài liệu](https://nextjs.org/docs/app/guides/static-exports)), vẫn phải build lại cả site.
- Bản Pages Router 0 JS là đường cũ, tên cờ có chữ `unstable`; không nên xây mới trên đó.

Component "không đổi" đúng với khối **không có state**. Khối dùng hook (carousel, bộ lọc) cần `'use client'` ở Next hoặc `client:*` ở Astro [chưa kiểm].

Chạy lại: `cd spikes/renderer && npm install --workspaces=false && node bench.mjs && node bench-extra.mjs`. Số thô: `results.json`, `results-extra.json`.

## B. GrapesJS 0.23.9

Chạy bằng Playwright trên Google Chrome cài sẵn, khung nhìn 1760×900. "UI" là chuột/bàn phím thật; "API" là gọi lệnh JavaScript. Ảnh và kết quả ở [spikes/grapesjs/evidence/](../spikes/grapesjs/evidence/).

| Việc | Cách thử | Kết quả [đo] |
|---|---|---|
| Trang trắng | UI | Được. Core không có sẵn khối nào; spike tự khai 7 khối |
| 2 và 3 cột | UI kéo khối | Được |
| Kéo chữ, ảnh, nút, video vào cột | UI | Được |
| Đổi rộng/cao ảnh, video | UI kéo tay nắm | Được (ảnh 200×120 → 155×93; video 320×180 → 263×153) |
| Chữ đè lên ảnh, di chuyển tự do | UI kéo; bật chế độ `absolute` bằng API | Được |
| Xếp lớp (z-index) | UI nhập ô z-index | Được |
| Kiểu riêng 3 thiết bị (40/28/16 px) | UI nhập ô; đổi thiết bị bằng API | Được, sinh `@media` 1023 px và 767 px |
| Section mới từ số 0, gõ chữ | UI | Được, nhưng xem lưu ý 1 |
| Undo/redo | UI phím tắt | Được, xem lưu ý 2 |
| Lưu JSON, mở lại | API, tải lại trang | HTML và CSS giống hệt |
| Render trên server không mở trình sửa | Node `headless:true` | Giống hệt bản trong trình duyệt |
| Gắn khối theo ID, đổi 1 ảnh đổi mọi nơi | API (DataSources) | Được trong phiên đang mở; **hỏng khi mở lại**, xem lưu ý 3 |

Lưu ý khi dùng thật:

1. **Chữ đang gõ chưa vào dữ liệu** cho tới khi bấm ra ngoài. `editor.select()` không đủ. Tự động lưu lúc đang gõ sẽ lưu chữ cũ.
2. Việc chọn/bỏ chọn cũng tính là một bước undo: sau một lần đổi cỡ rồi bỏ chọn, phải bấm Cmd+Z hai lần.
3. **Ảnh cũ bị kẹt.** File lưu ra chứa cả ràng buộc lẫn giá trị ảnh lúc lưu (`attributes.src`). Mở lại sau khi CMS đổi ảnh thì vẫn hiện ảnh cũ, và đổi tiếp dữ liệu cũng không cập nhật. Cách chữa đã thử: xoá `attributes.src` của khối có ràng buộc trước khi nạp ([render.mjs](../spikes/grapesjs/render.mjs)); sau đó cập nhật đúng cả lúc mở lẫn lúc đổi.
4. Viết ràng buộc dưới `attributes.src` cho ảnh thì ràng buộc bị **mất mà không báo lỗi**; phải viết ở thuộc tính `src` của component.
5. Mặc định nguồn dữ liệu được lưu luôn trong JSON của trang. Muốn một nguồn chung cho nhiều trang thì CMS phải bơm dữ liệu lúc nạp [đo ở test 14]; `loadProjectData` thay toàn bộ nguồn đã thêm trước đó.
6. Trên màn 1440 px, hai bảng bên làm khung sửa hẹp hơn 1024 px nên "Desktop" đang hiện kiểu tablet. Cần thu gọn bảng hoặc đặt bề rộng cố định.
7. Không có nút chọn dữ liệu trong giao diện core; người dùng cuối không tự gắn được nếu ta không làm thêm.

Chưa kiểm: người không rành kỹ thuật dùng có dễ không; bố cục kéo tự do (toạ độ px) co giãn ra sao trên điện thoại (nhiều khả năng phải chỉnh tay từng thiết bị); XSS/lọc HTML khi render; dán từ Word; chạm (tablet).

Chạy lại: `cd spikes/grapesjs && npm install --workspaces=false && node test.mjs` (cổng 4431).

## C. Phương án khác: WordPress + Bricks — **chưa thử**

Đáng cân nhắc vì yêu cầu là "người làm nội dung tự dựng trang" và đây là sản phẩm làm sẵn đúng việc đó.

- Giá: 79 USD/năm (1 site), 149 (3 site), 249 (không giới hạn), 599 USD trọn đời. Hết hạn gói năm thì site vẫn chạy nhưng mất cập nhật; không được dùng làm dịch vụ tạo web cho bên thứ ba ([bảng giá](https://bricksbuilder.io/pricing/)).
- Bốn breakpoint mặc định, thêm được breakpoint riêng ([tài liệu](https://academy.bricksbuilder.io/article/responsive-editing/)).
- Dữ liệu động từ bài viết, trường tuỳ biến (ACF, Meta Box…), vòng lặp ([tài liệu](https://academy.bricksbuilder.io/article/dynamic-data/)).
- Đổi lại: chuyển sang PHP, phải vá WordPress và plugin thường xuyên, bỏ phần React đang dựng [chưa kiểm].

Hai phương án xem qua rồi loại:
- **Webstudio**: AGPL-3.0 ([repo](https://github.com/webstudio-is/webstudio)), nhưng tài liệu chính thức ghi tự host Builder cho production "more difficult and currently not recommended" ([nguồn](https://docs.webstudio.is/university/self-hosting)).
- **Craft.js**: MIT ([repo](https://github.com/prevwong/craft.js)); bản npm mới nhất 0.2.12 phát hành 02/2025 [đo: `npm view`]; là thư viện để tự dựng trình sửa, không hơn Puck cho việc này.

## Đề xuất bước tiếp

1. Giữ Payload + Astro.
2. Trước khi chốt trình sửa: cho **người làm nội dung** làm cùng một trang khuyến mãi (chữ đè ảnh, chỉnh riêng điện thoại) trên bản Puck đang dựng và trên spike GrapesJS. Nếu Puck không đáp ứng, thử theo thứ tự: (a) thêm một khối "khung tự do" trong Puck; (b) dùng GrapesJS chỉ cho landing page, Astro nhúng HTML/CSS đã render. Cả (a) và (b) đều [chưa kiểm]; (b) nghĩa là nuôi hai trình sửa.
