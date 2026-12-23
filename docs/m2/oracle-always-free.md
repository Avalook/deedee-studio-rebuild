# Oracle Cloud Always Free (Ampere A1) cho DeeDee — đánh giá ngày 23/12/2026

Chưa đăng ký, chưa cấp máy.

## Kết luận
Chạy được về kỹ thuật và đủ tài nguyên. Rủi ro chính không phải cấu hình mà là Oracle: có thể hết chỗ khi tạo máy,
và thu hồi máy "rảnh". Dùng cho staging thì được nếu có backup để ngoài Oracle; chưa nên coi là nơi chạy chính thức.

## Giới hạn miễn phí (tài liệu chính thức)
| Mục | Giới hạn |
|---|---|
| Ampere A1 | 1.500 giờ OCPU và 9.000 GB-giờ mỗi tháng, tương đương 2 OCPU + 12 GB RAM |
| Ổ đĩa | 200 GB tổng, 5 bản backup volume |
| Băng thông ra | 10 TB/tháng |
| Vùng | Chỉ trong home region chọn lúc đăng ký |
| Thẻ | Phần lớn người dùng phải có số điện thoại và thẻ tín dụng; giữ tạm 1 USD rồi hoàn; không trừ tiền nếu không nâng cấp |
| Hết 30 ngày dùng thử | Tài khoản và máy Always Free vẫn chạy; A1 vượt 2 OCPU/12 GB bị tắt rồi xoá sau 30 ngày |

## Tương thích ARM64 (đo trên Mac, cũng là ARM64)
| Phần | Kết quả |
|---|---|
| Image ứng dụng (Astro, Payload, GrapesJS, forms) | Build và chạy `linux/arm64`, khoảng 0,7 GB |
| PostgreSQL 17, Caddy 2 | Image chính thức có ARM64, đã chạy |
| Bộ kiểm `bench/staging-check.mjs` | 45/45 trên ARM64 |

RAM lúc rảnh đo được khoảng 0,4 GB cả năm container; dữ liệu 1,3 GB. Lúc đăng web và build image cần nhiều hơn
(chưa đo đỉnh), 12 GB vẫn rất dư.

## Rủi ro
1. **Thu hồi máy rảnh:** trong 7 ngày mà CPU (95th percentile), mạng và RAM đều dưới 20% thì Oracle có thể thu hồi.
   Staging ít người dùng gần như chắc chắn rơi vào diện này. Tài liệu đã đọc không nói nâng lên Pay As You Go có tránh được hay không.
2. **Hết chỗ:** có thể báo "out of host capacity" khi tạo máy A1; phải thử lại sau.
3. **Khoá hoặc ngừng tài khoản do không dùng:** tài liệu đã đọc không nêu (trang FAQ chặn đọc tự động, chưa kiểm).
4. **Một máy duy nhất:** hỏng là mất web lẫn dữ liệu nếu không backup ra ngoài.

## Phương án backup (nếu dùng)
- Hằng đêm: `pg_dump` hai database `deedee`, `deedee_forms` và nén thư mục `media`, giữ 14 bản trên máy đó.
- Hằng tuần: kéo bản mới nhất về Mac (ngoài Oracle). Form liên hệ là dữ liệu khách: để quyền chỉ chủ máy đọc, không đưa lên Git.
- Mã nguồn đã ở GitHub; dựng máy mới = `deploy/import-data.sh` rồi `deploy/deploy.sh`.
- Chưa viết script backup và chưa diễn tập khôi phục.

## Nguồn
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
- https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier.htm
- https://docs.oracle.com/en-us/iaas/Content/Billing/Tasks/changingpaymentmethod.htm
