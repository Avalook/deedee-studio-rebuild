# Kiến trúc

```mermaid
flowchart LR
  NV([Người sửa web]) --> CMS
  subgraph CMS["Trang quản trị: Next.js + Payload"]
    ND[Biểu mẫu nội dung]
    ST[Trình kéo thả GrapesJS]
    PUB[Đăng website]
  end
  UI[["packages/ui: một bộ khối dùng chung"]]
  ST --- UI
  CMS --> DB[(Postgres: nội dung)]
  PUB -- "snapshot.json, chỉ nội dung đã duyệt" --> ASTRO[Astro dựng HTML tĩnh]
  UI --- ASTRO
  ASTRO -- "kiểm trang, link, ảnh rồi mới đổi" --> WEB["Máy chủ tĩnh"]
  Khach([Khách]) --> CADDY[Caddy] --> WEB
  CADDY --> FORMS[Dịch vụ form] --> FDB[(Postgres: tin khách gửi)]
  CMS -. chỉ đọc .-> FDB
```

| Điều cần giữ khi sửa | Lý do |
|---|---|
| Web công khai là tệp tĩnh, không gọi CMS | CMS hay database tắt thì web vẫn chạy |
| Khối viết một lần ở `packages/ui`, trình kéo thả và web dùng chung | Trong trình kéo thả thấy sao, lên web y vậy |
| Trang chỉ lưu mã ảnh, mã dự án, không lưu bản chép | Đổi một nơi là mọi nơi đổi |
| HTML từ trình kéo thả đi qua bộ lọc ở `apps/cms/src/lib/design.ts` | Chặn mã độc |
| Trang quản trị ở địa chỉ riêng | Trang web không dùng được phiên đăng nhập của quản trị |

## Trình chỉnh sửa

Mọi trang thường dùng **GrapesJS**. Hai khuôn chung (chi tiết dự án, bài viết) còn dùng bố cục Puck và chỉ lập trình viên sửa.

Bố cục Puck cũ của 7 trang vẫn nằm trong database. Muốn đưa một trang về như trước: quản trị đổi `engine` của trang thành `puck`. Khi PM nghiệm thu GrapesJS xong thì bỏ được đường lùi này.

## Tài liệu khác

`DATA-MODEL.md`: mô hình dữ liệu. `poc/`: báo cáo giai đoạn thử nghiệm, giữ để tra lại; lệnh trong đó thuộc các repo POC cũ, không chạy ở đây.
