# Bóc tách mã tự viết: Puck và GrapesJS (cùng backend Payload)

Số dòng đếm bằng `wc -l`, gồm cả dòng trống và chú thích. Cách xếp 21 yêu cầu (B1–B9, V1–V12 trong `EDITING-CAPABILITIES.md`) vào nhóm là phán đoán của người viết; mỗi yêu cầu tính một điểm, không theo độ khó.

## 1. "57% tự viết" của Puck thật ra là hai loại khác nhau

| Loại | Yêu cầu | Số | Ý nghĩa |
|---|---|---|---|
| **Động cơ chỉnh sửa tự viết** | B4, B6, B7, V4, V5, V6, V7, V8 | 8/21 (38%) | Ô chỉnh theo thiết bị, lớp tự do, kéo giãn. Puck không có; mình phải tự nuôi |
| **Tích hợp với nền CMS** | B9, V1, V10, V12 | 4/21 (19%) | Mẫu, tạo trang, lưu, khôi phục phiên bản. Phương án nào cũng phải viết |

Con số cần so sánh giữa hai trình sửa là **38%**, không phải 57%.

## 2. Cùng 21 yêu cầu

| Lấy từ đâu | Puck | GrapesJS |
|---|---|---|
| Có sẵn trong trình sửa | 6 | 6 |
| Có sẵn, cần khai báo cấu hình | 3 (B5, V2, V9) | 10 (B4, B6, B7, V2, V4–V9) |
| Code tích hợp với CMS | 4 (B9, V1, V10, V12) | 4 (B5, V1, V10, V12) |
| Động cơ chỉnh sửa tự viết | 8 | 0 |
| Chưa làm | 0 | 1 (B9: mẫu dùng lại) |

GrapesJS đã thử thật: `bench/studio-ui.mjs` 15/15 và `bench/studio-features.mjs` 9/9 (kết quả lưu ở `evidence/trials-m11/`). Chưa thử: bố cục riêng cho máy tính bảng (V8), màu nền (B5), kéo nút và video (V3), cảm ứng.

## 3. Mã theo phần, mức rủi ro

### Puck

| Phần | Tệp | Dòng | Loại | Rủi ro khi nâng cấp |
|---|---|---|---|---|
| Tay nắm kéo, đổi kích thước, khung khối | `packages/ui/src/frame.tsx` | 202 | Động cơ | **Cao**: bám vào cách Puck phủ lớp chọn, toạ độ trong iframe; đã phải sửa một lỗi lớp phủ ở M1 |
| Ô chỉnh theo thiết bị, ô lớp | `packages/ui/src/fields.tsx` (khoảng 120/226) | ~120 | Động cơ | Vừa: dùng API trường tuỳ biến của Puck |
| Sinh CSS theo thiết bị | `packages/ui/src/lib/style.ts` | 121 | Động cơ | Thấp: hàm thuần của mình, nhưng mỗi thuộc tính mới phải tự thêm |
| Màn soạn: thanh công cụ, lưu, mẫu, phiên bản | `apps/cms/src/app/(editor)/*` | 508 | Tích hợp | Vừa |

### GrapesJS

| Phần | Tệp | Dòng | Loại | Rủi ro khi nâng cấp |
|---|---|---|---|---|
| Màn soạn trong Payload Admin | `components/studio/StudioClient.tsx`, `StudioView.tsx`, `studio.css` | ~300 | Tích hợp | Vừa: đổi ngôn ngữ, lưu, khôi phục đều tự nối |
| Khai báo khối, ô cấu hình, bộ chỉnh kiểu | `components/studio/setup.ts` | 212 | Cấu hình + khối nghiệp vụ | Vừa: phụ thuộc API component, trait của GrapesJS |
| Lọc HTML/CSS/JSON trước khi lưu | `lib/design.ts` | 53 | **Bảo mật** | **Cao và vĩnh viễn**: người soạn gửi được HTML tuỳ ý; Puck không có mặt này |
| Ghép khối nghiệp vụ vào HTML | `packages/ui/src/grapes/*` | 145 | Khối nghiệp vụ | Thấp |
| CSS của site cho khung soạn | `app/design-assets/...` | 26 | Đường vòng | Thấp |

## 4. Đường vòng đã phải dùng với GrapesJS

- Chỉ lưu **mã** ảnh trong `data-media`, tự gán lại địa chỉ khi mở. Nếu dùng cơ chế dữ liệu động có sẵn, ảnh cũ bị giữ lại (nguyên nhân đã tìm trong spike).
- Bật `selectorManager.componentFirst`. Mặc định, đổi cỡ một tiêu đề trên điện thoại sẽ đổi **mọi** tiêu đề cùng kiểu.
- Gắn lớp CSS của site vào `<html>` của khung soạn mỗi lần khung được dựng lại.
- Sau khi kéo phần tử tự do, cú bấm đầu tiên vào phần tử khác không chọn được; phải bấm hai lần (đo trong `studio-ui.mjs`). Chưa sửa.

## 5. Điều ảnh hưởng tới chi phí lâu dài

1. **Khối nghiệp vụ hiện viết theo khuôn Puck** (`packages/ui/src/blocks`, GrapesJS đang mượn để dựng). Chọn B thì hoặc giữ thư viện Puck làm phụ thuộc, hoặc viết lại phần khai báo khối.
2. **Hai ngôn ngữ:** Puck giữ một bố cục, chữ có ô VI/EN. GrapesJS giữ **hai bản thiết kế riêng**, sửa bố cục tiếng Việt không tự sang tiếng Anh.
3. **Đầu trang, chân trang** hiện trong khung soạn của Puck, không hiện trong khung GrapesJS.
4. **Giao diện GrapesJS** mặc định tiếng Anh một phần và khác phong cách Payload.
5. **Vị trí tự do không tự thích ứng** ở cả hai: phải chỉnh riêng cho điện thoại.
6. Cả hai thư viện đều còn ở phiên bản 0.x, nâng cấp có thể đổi API. Ghim phiên bản và chạy lại các kịch bản kiểm trước khi nâng.
