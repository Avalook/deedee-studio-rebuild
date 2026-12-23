# Kiểm tính toàn vẹn dữ liệu M1.1

Instance `qa` (CMS 3700, web 4700, database `m11_qa`), dữ liệu nhập cuối cùng sao từ `deedee_poc`.

| Lần | Mã | Kết quả |
|---|---|---|
| 1 | trước khi sửa | 68 ca: 53 đạt, 15 rớt (`evidence/integrity-m11/results-run1.json`) |
| 2 | sau đợt sửa đầu | 85 ca (thêm ca phá mã mới): 78 đạt, 7 rớt |
| 3 | sau đợt sửa hai | 81 đạt, 4 rớt; 3 ca trong đó rớt vì bản sửa giờ **từ chối** còn ca kiểm chờ lưu được |
| 4 | cùng mã, ca kiểm sửa theo hành vi mới | **84 đạt, 1 rớt** (`evidence/integrity-m11/results.json`) |

Chạy lại: `scripts/dev.sh start qa`, rồi `CMS_URL=http://localhost:3700 DD_VAR=$PWD/var-qa node bench/integrity.mjs`. Bộ kiểm có sửa dữ liệu, đăng web, giết và khởi động lại `qa`, rồi tự dọn.

## Số liệu (lần chạy đầu; lần 4 xác nhận số bản ghi về đúng như lúc nhập)

9 trang, 84 dự án, 164 bài viết, 9 nhận xét, 25 đối tác, 2058 media, không thiếu tệp. Database M1, `qa` và web khớp nhau. 413 địa chỉ (205 VI, 208 EN) đều trả 200. Tiêu đề EN có ở 7 trang, 57 bài viết, 0 dự án (trang `/en/` của dự án hiện chữ tiếng Việt).

## Ca còn rớt

**A18-puck (giới hạn thiết kế).** Puck giữ VI và EN chung một cây bố cục, nên người duyệt đăng cả hai ngôn ngữ một lúc, kể cả khi chỉ xem tab VI. GrapesJS duyệt riêng từng ngôn ngữ.

## Lỗi đã đóng (kiểm lại ở lần 4)

| Mức | Lỗi | Cách sửa |
|---|---|---|
| Nặng | Người không có quyền đăng đổi được ảnh, mô tả ảnh đang dùng | Sửa media cần quyền đăng |
| Nặng | Thay tệp hoặc cắt ảnh ghi đè tệp cũ | Từ chối thay tệp; tắt cắt và điểm lấy nét |
| Nặng | Xoá được ảnh mà phiên bản cũ còn cần | Chặn xoá quét cả phiên bản cũ |
| Nặng | Nút Publish ở form quản trị đăng bản vẽ chưa ai xem | Từ chối (409) khi nháp khác bản đã đăng |
| Nặng | GrapesJS: duyệt VI kéo theo nháp EN | Duyệt riêng từng ngôn ngữ; EN phải duyệt sau VI |
| Nặng | GrapesJS: xung đột khi lưu làm mất bài | Nút "Lấy lại bản chưa lưu" |
| Nặng | Studio lưu nháp làm khoá trang Puck | Studio chỉ nhận trang GrapesJS |
| Nặng | Sao lưu sao nhầm database | `backup.sh <puck\|grapes\|qa>` |
| Vừa | API cập nhật không nói rõ trạng thái làm trang biến khỏi web | Coi là lưu nháp |
| Vừa | Ảnh nền `url('/media/…')` bị xoá | Sửa bộ lọc CSS |
| Vừa | Puck "lưu" trang GrapesJS mà web không đổi | Chuyển sang Studio, từ chối lưu |
| Vừa | Khôi phục phiên bản không hỏi | Hỏi trước khi bỏ phần chưa lưu |

Các đường lỗi về quyền, thay tệp, chặn xoá và sao lưu nằm trong mã dùng chung có từ M1, nên **bản POC M1 (cổng 3400) nhiều khả năng cũng mắc**. M1 chưa được chạy bộ kiểm này và được giữ nguyên.

## Còn hạn chế

- Chặn xoá ảnh chậm: khoảng 2,2 giây mỗi ảnh khi có 5318 phiên bản.
- Ảnh đang nằm trong phiên bản cũ thì không xoá được cho tới khi phiên bản đó bị đẩy ra (giữ 50 bản mỗi mục).
- Bản sao lưu không gồm `releases/`: sau khi khôi phục không rollback về bản đăng cũ được.
- Muốn đổi ảnh phải tải ảnh mới rồi chọn lại.

## Chưa kiểm

- CMS chết đúng giữa lúc đổi symlink và lúc ghi trạng thái (đọc `lib/publisher.ts` thấy có khoảng hở).
- Mất điện, đầy đĩa, mất database giữa lúc đăng; nhiều tiến trình CMS (khoá lưu chỉ đúng với một).
- Snapshot không chạy trong một transaction.
- Hai form quản trị ghi đè tiêu đề hoặc SEO của nhau.
- Safari, Firefox, điện thoại thật; sao lưu khi CMS đang ghi.
