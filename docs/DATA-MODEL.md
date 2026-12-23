# Mô hình dữ liệu

Nguồn sự thật là Postgres của CMS. Web công khai không đọc database: mỗi lần đăng, CMS xuất một **snapshot** JSON (`packages/ui/src/types.ts`, `schemaVersion: 1`) rồi Astro dựng web từ đó.

```mermaid
erDiagram
  PAGES ||--o{ BLOCK : "layout (Puck JSON)"
  BLOCK }o--o{ PROJECTS : "tham chiếu theo ID hoặc truy vấn"
  BLOCK }o--o{ POSTS : "tham chiếu"
  BLOCK }o--o{ MEDIA : "tham chiếu"
  PROJECTS }o--|| MEDIA : "ảnh bìa"
  PROJECTS }o--o{ MEDIA : "bộ ảnh"
  POSTS }o--|| MEDIA : "ảnh bìa"
  TESTIMONIALS }o--o| MEDIA : "avatar"
  PARTNERS }o--|| MEDIA : "logo"
  SETTINGS }o--|| MEDIA : "logo"
  TEMPLATES ||--o{ BLOCK : "khối lưu dùng lại"
  RELEASES ||--|| SNAPSHOT : "bản đã đăng"
```

| Yêu cầu tách biệt | Nằm ở đâu |
|---|---|
| Nội dung nghiệp vụ | `projects`, `posts`, `testimonials`, `partners` |
| Bố cục | `pages.layout` (cây khối, chỉ giữ ID) |
| Design token | `settings.tokens` |
| Định nghĩa component | mã nguồn `packages/ui` |
| Media | `media` (file trong `var/media`, alt VI/EN, các cỡ WebP) |
| Bản dịch | Payload localization vi/en; chữ trong khối là `{vi, en}`; `onlyIn` cho bài một ngôn ngữ |
| Bản nháp / đã đăng | drafts và versions của Payload |
| Bản phát hành | `releases` + `var/releases/<id>/{snapshot.json, site/}` |

**Đổi ảnh một lần:** khối chỉ giữ ID dự án, nên đổi `projects.cover` là mọi nơi đổi theo. Đã kiểm ở tình huống "C" của `bench/acceptance.mjs`.

**Migration:** database dùng Payload migrations (`apps/cms/src/migrations`). Bố cục mang `schemaVersion` và đi qua `migrateLayout()`. Hiện mới có phiên bản 1, **chưa từng chạy một lần nâng phiên bản thật**.

**Xuất dữ liệu:** `node scripts/export.mjs` cho JSON + media. Nội dung nghiệp vụ và media đọc được ở bất kỳ hệ thống nào. Cây bố cục là định dạng của Puck: chuyển sang công cụ khác phải viết bộ chuyển đổi và viết lại component.
