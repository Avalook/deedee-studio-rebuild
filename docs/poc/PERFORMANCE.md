# Tốc độ: web hiện tại và POC

Đo lab ngày 22/12/2026, Chrome 159, trung vị 5 lần. Dữ liệu gốc: `docs/evidence/perf/perf.json`, `interact.json`.

- **Điện thoại**: 390×844, mạng Slow 4G, CPU chậm 4 lần. **Máy bàn**: 1440×900, không bóp mạng.
- Ba bản được đo: **web thật** (deedeestudio.net), **bản chép web thật** chạy trên máy này (cùng điều kiện mạng với POC), **POC** chạy trên máy này.
- So công bằng nhất là **bản chép ↔ POC**. Web thật còn chịu độ trễ Internet thật.
- Đây không phải số liệu người dùng thật (field). Chưa có INP. TBT không thay cho INP.

## Điện thoại, lần mở đầu tiên (không cache)

| Trang | Chỉ số | Web thật | Bản chép | POC |
|---|---|---|---|---|
| Trang chủ | Nội dung đầu tiên (FCP) | 2,2 s | 1,7 s | 1,4 s |
| | Phần lớn nhất (LCP) | 30,0 s | 4,6 s | 1,4 s |
| | Khung hình video đầu | 30,0 s | 4,6 s | **8,1 s (chậm hơn bản chép)** |
| | Số yêu cầu / dung lượng | 143 / 16,5 MB | 136 / 17,1 MB | 56 / 1,8 MB |
| Dự án | FCP / LCP | 1,8 / 40,6 s | 1,0 / 13,6 s | 1,4 / 3,8 s |
| | Số yêu cầu / dung lượng | 120 / 8,3 MB | 113 / 7,7 MB | 43 / 0,44 MB |
| Chivalware | FCP / LCP | 2,6 / 11,5 s | 1,6 / 6,6 s | 1,3 / 3,4 s |
| | Độ xô lệch (CLS) | 0,037 | 0,037 | **0,086 (kém hơn, vẫn dưới 0,1)** |
| Bài viết | FCP / LCP | 4,9 / 4,9 s | 4,4 / 4,4 s | 1,3 / 1,3 s |

Dung lượng là tổng tải trong cửa sổ đo (tải xong + 10 giây). Video còn tải tiếp sau đó.

| Trang chủ, điện thoại | Web thật | Bản chép | POC |
|---|---|---|---|
| HTML / CSS / JS (KB) | 313 / 5 / 549 | 151 / 5 / 58 | 9 / 15 / 3 |
| Ảnh / video / font (KB) | 11174 / 4376 / 461 | 11180 / 5598 / 462 | 443 / 1080 / 251 |
| Phần tử DOM | 6625 | 6622 | 465 |
| TBT / số tác vụ dài | 198 ms / 5 | 95 ms / 1 | 0 ms / 1 |
| TTFB | 782 ms | 563 ms (giả lập) | 563 ms (giả lập) |

Lần mở thứ hai (có cache), trang chủ: LCP web thật 0,74 s, bản chép 1,32 s, POC 0,63 s; video 0,73 / 1,31 / 1,21 s.

## Máy bàn

Web thật lần đầu: LCP 0,9 s (trang chủ), 0,5 s (dự án), 1,1 s (Chivalware và bài viết). Hai bản chạy trên máy đều dưới 0,2 s vì không bóp mạng, nên không dùng để so. Đáng chú ý: video trang chủ tải 15,0 MB trên web thật, 3,3 MB ở POC trong cùng cửa sổ đo.

## Thao tác trên điện thoại

Trung vị 5 lần, Slow 4G, CPU chậm 4 lần (`bench/interact.mjs`; dữ liệu `interact.json`, chuyển trang ở `navigate.json`).

| Thao tác | Web thật | Bản chép | POC |
|---|---|---|---|
| Mở menu (từ lúc bấm đến khi menu hiện) | 37 ms | 38 ms | 35 ms |
| Lọc dự án theo thẻ | 49 ms | 48 ms | 37 ms |
| Chuyển trang qua menu (đến nội dung đầu tiên) | 1,12 s | 0,98 s | 0,64 s |

Menu và bộ lọc hiện tại đã nhanh; POC không khác biệt đáng kể. Đây không phải INP.

## Xuất bản

- Dựng và phát hành 413 trang từ dữ liệu gần thật (2.058 tệp media, 84 dự án, 164 bài): 2,4 giây, đo một lần. Mục tiêu dưới 2 phút.
- Quay lại bản trước: 552 ms, đo một lần.

## Vì sao POC nhẹ hơn, và đừng quy hết cho kiến trúc

1. **Nén và đổi cỡ ảnh, video** chiếm phần lớn chênh lệch dung lượng. Video hero POC là 720p, 7 MB; bản hiện tại là 1080p, 44 MB. Việc này làm được trên web hiện tại mà không cần viết lại.
2. **HTML và JS**: POC sinh trang tĩnh, gần như không có JS. Phần này là lợi ích của kiến trúc.
3. **POC chưa đầy đủ như web thật** (xem [LIMITATIONS.md](LIMITATIONS.md)), nên một phần nhẹ hơn là do thiếu.

## Điểm POC còn kém

- Video trang chủ trên điện thoại hiện chậm: 8,1 s so với 4,6 s của bản chép. Đoán nguyên nhân: POC chỉ bắt đầu tải video sau khi JS chạy, lúc đó video phải chia băng thông với ảnh và font. Chưa kiểm chứng.
- CLS trang Chivalware 0,086, gần ngưỡng 0,1.
- Trang Dự án: nội dung đầu tiên 1,4 s, chậm hơn bản chép (1,0 s). Phần lớn nhất vẫn nhanh hơn nhiều.
- LCP trang chủ 1,4 s là do phần tử lớn nhất là chữ, không phải video. Người xem vẫn chờ video 8 giây mới thấy chuyển động.
