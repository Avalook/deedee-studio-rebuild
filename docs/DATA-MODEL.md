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
| Bố cục trang thường | `pages.design.{vi,en}` của GrapesJS: HTML, CSS và thiết lập khối trong `data-dd-props`, chỉ giữ ID. Không có `en` thì tiếng Anh dùng chung bố cục `vi` |
| Bố cục hai khuôn chung | `pages.layout` (cây khối Puck) |
| Tin khách gửi | database riêng `deedee_forms` |
| Design token | `settings.tokens` |
| Định nghĩa component | mã nguồn `packages/ui` |
| Media | `media` (file trong `var/media`, alt VI/EN, các cỡ WebP) |
| Bản dịch | Payload localization vi/en; chữ trong khối là `{vi, en}`; `onlyIn` cho bài một ngôn ngữ |
| Bản nháp / đã đăng | drafts và versions của Payload |
| Bản phát hành | `releases` + `var/releases/<id>/{snapshot.json, site/}` |

**Đổi ảnh một lần:** khối chỉ giữ ID dự án, nên đổi `projects.cover` là mọi nơi đổi theo.
**Migration:** database dùng Payload migrations (`apps/cms/src/migrations`). Bố cục mang `schemaVersion` và đi qua `migrateLayout()`. Hiện mới có phiên bản 1, **chưa từng chạy một lần nâng phiên bản thật**.

**Xuất dữ liệu:** `node scripts/export.mjs` cho JSON + media. Nội dung nghiệp vụ và media đọc được ở bất kỳ hệ thống nào. Phần tự dựng trong trang là HTML và CSS thường; khối DeeDee cần `packages/ui` để vẽ ra.
