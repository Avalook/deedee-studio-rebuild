# Kiến trúc đã dựng thật trong POC

```mermaid
flowchart LR
  PM([PM / biên tập]) --> CMS
  subgraph CMS["CMS — Next.js + Payload (:3400)"]
    ADMIN[Quản trị nội dung]
    ED[Trình chỉnh sửa Puck]
    PUB[Publisher]
  end
  UI[["packages/ui — component React dùng chung"]]
  ED --- UI
  CMS --> DB[(Postgres deedee_poc)]
  CMS --> MEDIA[/var/media/]
  PUB -- snapshot.json --> ASTRO[Astro build]
  UI --- ASTRO
  ASTRO --> REL[/var/releases/id/site/]
  REL -- "đổi symlink (atomic)" --> CUR[/var/current/]
  CUR --> STATIC["Máy chủ tĩnh (:4400)"]
  Khach([Khách]) --> STATIC
  Khach -- gửi form --> FORMS["Dịch vụ form (:4410)"] --> FDB[(Postgres deedee_forms)]
```

## Xuất bản

```mermaid
sequenceDiagram
  participant B as Biên tập
  participant C as CMS
  participant A as Astro
  participant S as Web
  B->>C: Lưu nháp (web không đổi)
  B->>C: Xem trước → build bản nháp ở :4401 (cần token)
  B->>C: Duyệt đăng, rồi Đăng website
  C->>A: snapshot chỉ gồm nội dung đã duyệt
  A->>C: thư mục site mới
  C->>C: kiểm trang, link, media
  alt đạt
    C->>S: đổi symlink sang bản mới
  else không đạt
    C-->>B: báo lỗi, web cũ giữ nguyên
  end
```

## Trả lời 10 câu hỏi kiến trúc

| # | Câu hỏi | Trả lời | Căn cứ |
|---|---|---|---|
| 1 | Sao cần Astro khi Payload đã dùng Next.js? | Không bắt buộc. Astro cho web công khai 0 KB runtime React và một thư mục tĩnh tự đứng được | đo ở `SPIKES.md` |
| 2 | Lợi ích có đủ bù phức tạp? | Đủ, nếu giữ yêu cầu "CMS tắt web vẫn chạy" và quay lui bằng thư mục. Đổi lại thêm một app và bước xuất snapshot | đo + đã dựng |
| 3 | Dùng chung component giữa Puck và Astro? | Được: cùng `packages/ui` | đã dựng |
| 4 | Có phải giữ hai bộ giao diện? | Không | đã dựng |
| 5 | Puck đáp ứng bao nhiêu? | Xem `EDITING-CAPABILITIES.md` | kiểm từng tiêu chí |
| 6 | Thay Puck/Payload được không? | Nội dung và media xuất được; bố cục và editor phải làm lại | `export.mjs`, `COSTS-AND-LOCKIN.md` |
| 7 | CMS tắt, web còn chạy? | Có, cả khi tắt database | acceptance "3" |
| 8 | Sửa nhỏ có build lại cả web? | Có, toàn bộ 413 trang, khoảng 3 giây trên máy này | acceptance; máy chủ thật chưa đo |
| 9 | Giảm dịch vụ được không? | Được: CMS, publisher, máy chủ tĩnh cùng một VPS; form có thể gộp vào CMS nhưng khi đó CMS tắt thì form tắt | suy luận |
| 10 | Đồng bộ nội dung, thiết kế, media? | Mỗi release đóng băng một snapshot; media không bị xoá khi còn được tham chiếu ở bản hiện hành | acceptance "8"; **bản cũ không được bảo vệ** |

## Lệch so với sơ đồ đề xuất ở M0

Chưa dùng Cloudflare R2/Stream (media để trên đĩa), chưa có CI/CD, chưa có hàng đợi build (khoá một tiến trình).
