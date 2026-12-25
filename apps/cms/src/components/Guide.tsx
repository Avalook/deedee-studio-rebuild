'use client'

import React, { useEffect, useState } from 'react'
import './guide.css'

type Link = [href: string, label: string]
type Topic = { id: string; title: string; steps?: React.ReactNode[]; notes?: React.ReactNode[]; links?: Link[]; only?: 'app' | 'server' }

const HOME: Link = ['/admin', 'Trang chính']
const PROJECTS: Link = ['/admin/collections/projects', 'Dự án']
const POSTS: Link = ['/admin/collections/posts', 'Bài viết']
const MEDIA: Link = ['/admin/collections/media', 'Ảnh / video']
const SETTINGS: Link = ['/admin/globals/settings', 'Menu, chân trang']

const BASIC: Topic[] = [
  {
    id: 'ba-buoc',
    title: 'Ba bước để khách thấy',
    steps: [
      <><b>Sửa</b> bài, dự án hoặc trang.</>,
      <>Bấm <b>Duyệt để đăng</b> trong bài (ở trình kéo thả là <b>Lưu &amp; duyệt đăng</b>).</>,
      <>Về trang chính, bấm <b>Đăng website</b>. Khoảng 1–2 phút sau chuông kêu: <b>Web đã hiện bản mới</b>.</>,
    ],
    notes: [<>Chưa muốn cho khách thấy thì chỉ bấm <b>Lưu bản nháp</b>.</>],
    links: [HOME],
  },
  {
    id: 'them-du-an',
    title: 'Thêm một dự án',
    steps: [
      <>Ở trang chính, bấm <b>+ Thêm</b> cạnh <b>Dự án</b>.</>,
      <>Điền tiêu đề, tóm tắt. Đường dẫn để trống thì app tự đặt theo tiêu đề.</>,
      <>Kéo ảnh vào ô <b>Ảnh bìa</b>.</>,
      <>Chọn <b>Loại</b>. Dự án sẽ nằm ở thẻ cùng tên trên trang Dự án của website.</>,
      <>Bấm <b>Duyệt để đăng</b>, rồi về trang chính bấm <b>Đăng website</b>.</>,
    ],
    links: [PROJECTS],
  },
  {
    id: 'viet-bai',
    title: 'Viết một bài tin tức',
    steps: [
      <>Ở trang chính, bấm <b>+ Thêm</b> cạnh <b>Bài viết</b>. Điền tiêu đề, trích dẫn ngắn, ảnh bìa.</>,
      <>Ở mục <b>Nội dung</b>, thêm lần lượt các khối: Tiêu đề, Đoạn văn, Danh sách, Ảnh, Nhúng (YouTube).</>,
      <>Muốn chữ đậm, nghiêng hay có link: bôi đen chữ rồi bấm nút ngay dưới ô.</>,
      <>Chọn <b>Nhóm ở trang Tin tức</b>.</>,
      <>Bấm <b>Duyệt để đăng</b>, rồi <b>Đăng website</b>.</>,
    ],
    links: [POSTS],
  },
  {
    id: 'sua-trang',
    title: 'Sửa chữ, ảnh trên một trang',
    steps: [
      <>Ở trang chính, mục <b>Bố cục trang</b>, bấm tên trang.</>,
      <>Bấm vào khối muốn sửa. Sửa chữ, ảnh ở cột bên phải.</>,
      <>Bấm <b>Lưu &amp; duyệt đăng</b>, rồi <b>Đăng website</b>.</>,
    ],
    links: [HOME],
  },
  {
    id: 'lo-tay',
    title: 'Lỡ tay thì sao',
    notes: [
      <>Vừa sửa sai trong trình kéo thả: bấm <b>Hoàn tác</b>.</>,
      <>Đã lên web mà sai: trang chính, mở <b>Các lần đăng trước</b> ở cuối trang, bấm <b>Quay lại bản này</b>.</>,
      <>Đăng bị lỗi thì web vẫn giữ bản cũ. Khách không thấy trang hỏng.</>,
    ],
  },
]

const DETAIL: Topic[] = [
  {
    id: 'trang-chinh',
    title: 'Trang chính',
    notes: [
      <><b>Đăng website</b>: trạng thái web, nút đăng và xem trước.</>,
      <><b>Vừa sửa</b>: năm mục sửa gần nhất, kèm nơi nó đang nằm. <b>Nháp</b>: chưa duyệt. <b>Chờ đăng</b>: đã duyệt, chưa bấm Đăng website. <b>Đang lên web</b>: đã gửi, đợi 1–2 phút. <b>Trên web</b>: khách thấy rồi, có link <b>Xem trên web</b>.</>,
      <><b>Nội dung</b>: dự án, bài viết, ảnh, nhận xét, đối tác, menu.</>,
      <><b>Bố cục trang</b>: bấm tên trang để mở trình kéo thả.</>,
      <><b>Chuông</b> góc trên: báo khi web hiện bản mới, hoặc khi đăng bị lỗi.</>,
    ],
    links: [HOME],
  },
  {
    id: 'xem-truoc',
    title: 'Xem trước khi đăng',
    steps: [
      <>Bấm <b>Xem trước</b> ở trang chính. App dựng bản thử gồm cả bản nháp, xong thì tự mở.</>,
      <>Chỉ mình bạn thấy bản này. Lỡ đóng thì bấm <b>Mở bản xem trước gần nhất</b>.</>,
    ],
    notes: [<>Sửa thêm thì bấm <b>Xem trước</b> lần nữa để bản thử cập nhật.</>],
    links: [HOME],
  },
  {
    id: 'du-an',
    title: 'Dự án',
    notes: [
      <><b>Loại</b> quyết định thẻ trên trang Dự án: Originals, Long-form, Short-form hoặc Game. Trang đó mở sẵn thẻ Originals, nên dự án loại khác phải bấm thẻ mới thấy.</>,
      <><b>Thứ tự</b>: số nhỏ đứng trước.</>,
      <><b>Đường dẫn trailer</b>: link YouTube hoặc Vimeo.</>,
      <><b>Bộ ảnh</b>: các ảnh thêm ở trang chi tiết dự án.</>,
      <>Muốn dự án hiện ở trang chủ: mở <b>Trang chủ</b> trong Bố cục trang, bấm khối <b>Lưới dự án</b>, thêm dự án vào danh sách ở cột phải.</>,
      <>Đổi tên hay ảnh bìa một lần ở đây thì mọi trang có dự án đó đều đổi theo.</>,
    ],
    links: [PROJECTS],
  },
  {
    id: 'bai-viet',
    title: 'Bài viết',
    notes: [
      <><b>Ngày đăng</b> quyết định thứ tự: bài mới đứng trước.</>,
      <><b>Nhóm ở trang Tin tức</b>: Hoạt động, Góc chuyên gia hoặc Kiến thức.</>,
      <>Kéo khối ở lề trái để đổi thứ tự các phần trong bài.</>,
      <>Mục <b>Khi hiện trên Google và mạng xã hội</b>: tiêu đề, mô tả và ảnh hiện khi chia sẻ link. Để trống thì web tự lấy từ bài.</>,
    ],
    links: [POSTS],
  },
  {
    id: 'anh-video',
    title: 'Ảnh và video',
    notes: [
      <>Nhận ảnh JPG, PNG, WebP, GIF và video MP4, WebM, MOV; mỗi tệp dưới 95 MB. Nên dùng MP4 cho video, MOV có máy không mở được.</>,
      <>Ảnh iPhone (HEIC) được tự đổi sang JPG.</>,
      <>App tự tạo các cỡ nhỏ để web tải nhanh. Không cần thu nhỏ ảnh trước.</>,
      <>Điền <b>Mô tả ảnh</b> để Google và người khiếm thị hiểu ảnh.</>,
      <>Không thay tệp của ảnh đã có được. Tải ảnh mới rồi chọn lại trong bài.</>,
      <>Ảnh đang dùng ở đâu đó thì app không cho xoá và nói rõ đang dùng ở đâu.</>,
    ],
    links: [MEDIA],
  },
  {
    id: 'keo-tha',
    title: 'Trình kéo thả',
    steps: [
      <>Bấm một khối để chọn. Cột phải hiện chữ, ảnh, danh sách của khối đó.</>,
      <>Thêm khối: mở thẻ <b>Khối</b> ở cột phải, kéo khối vào trang.</>,
      <>Đổi chỗ: giữ nút <b>bốn mũi tên</b> trên khối rồi kéo.</>,
      <>Bấm <b>Xem thử</b> để xem ở cỡ máy tính, máy tính bảng, điện thoại.</>,
      <>Bấm <b>Lưu nháp</b> hoặc <b>Lưu &amp; duyệt đăng</b>.</>,
    ],
    notes: [
      <>Nhóm <b>Khối DeeDee</b> đã đúng kiểu của web, nên dùng trước. Nhóm Bố cục và Nội dung để tự dựng phần riêng.</>,
      <>Thẻ <b>Thiết lập</b>: chữ, ảnh, link của khối đang chọn. Thẻ <b>Kiểu</b>: màu, cỡ chữ, khoảng cách. Thẻ <b>Lớp</b>: danh sách mọi phần trên trang.</>,
      <>Bấm <b>Điện thoại</b> ở thanh trên rồi mới đổi kiểu thì chỉ điện thoại đổi.</>,
      <>Nút <b>Thêm</b> ở thanh trên có: <b>Đầu trang</b> (kiểu nền của thanh menu ở trang này), <b>Lưu làm mẫu</b> (cất khối đang chọn hoặc cả trang để dùng lại), <b>Phiên bản</b>.</>,
      <>App tắt ngang: mở lại trang đó, bấm <b>Lấy lại bản chưa lưu</b>.</>,
    ],
    links: [HOME],
  },
  {
    id: 'trang-moi',
    title: 'Tạo trang mới',
    steps: [
      <>Trang chính, bấm <b>Tạo trang mới</b>, đặt tên. Đường dẫn lấy theo tên.</>,
      <>Dựng trang, bấm <b>Lưu &amp; duyệt đăng</b>.</>,
      <>Muốn trang có trên menu: mở <b>Menu, chân trang</b>, thêm một dòng ở mục <b>Menu</b> với đường dẫn của trang, ví dụ <code>/khuyen-mai</code>, rồi duyệt.</>,
      <>Bấm <b>Đăng website</b>.</>,
    ],
    links: [HOME, SETTINGS],
  },
  {
    id: 'tieng-anh',
    title: 'Tiếng Anh',
    notes: [
      <>Dự án, bài viết: đổi ô <b>Ngôn ngữ</b> ở góc trên sang English rồi điền. Bài mới luôn tạo ở Tiếng Việt trước.</>,
      <>Trang kéo thả: bấm <b>Bản dịch EN</b>, điền chữ Anh bên phải, bấm <b>Ghi bản dịch</b>, rồi lưu.</>,
      <>Chỗ nào để trống thì trang tiếng Anh hiện chữ Việt.</>,
      <><b>Tách bố cục EN</b> (trong nút <b>Thêm</b>) chỉ dùng khi trang tiếng Anh cần bố cục khác hẳn. Tách rồi thì phải sửa hai nơi.</>,
    ],
  },
  {
    id: 'menu',
    title: 'Menu, chân trang, nhận xét, đối tác',
    notes: [
      <><b>Menu, chân trang</b>: tên và link trên menu, chữ và link cuối trang, mạng xã hội, màu và phông chữ.</>,
      <><b>Nhận xét</b>: lời khách khen. <b>Đối tác</b>: logo. Cả hai có ô <b>Thứ tự</b>, số nhỏ đứng trước.</>,
    ],
    links: [SETTINGS, ['/admin/collections/testimonials', 'Nhận xét'], ['/admin/collections/partners', 'Đối tác']],
  },
  {
    id: 'go-bai',
    title: 'Gỡ hoặc xoá một bài',
    steps: [
      <>Mở bài, bấm nút <b>ba chấm</b> ở góc phải.</>,
      <>Chọn <b>Bỏ duyệt</b> để gỡ khỏi web nhưng giữ bài, hoặc <b>Xóa</b> để bỏ hẳn.</>,
      <>Bấm <b>Đăng website</b>. Đăng xong bài mới biến khỏi web.</>,
    ],
    notes: [<>Nên dùng <b>Bỏ duyệt</b>. Xoá rồi thì không tự lấy lại được trong app.</>],
  },
  {
    id: 'ban-cu',
    title: 'Lấy lại bản cũ',
    notes: [
      <>Một bài, dự án: mở <b>Danh sách phiên bản</b>, chọn bản cũ, bấm khôi phục. Bản cũ đã từng duyệt thì thành “Đã duyệt” ngay, chỉ còn bấm <b>Đăng website</b>.</>,
      <>Một trang kéo thả: bấm <b>Thêm</b>, <b>Phiên bản</b>, rồi <b>Khôi phục</b>. Bản này thành nháp, muốn lên web thì duyệt và đăng.</>,
      <>Cả website: trang chính, <b>Các lần đăng trước</b>, bấm <b>Quay lại bản này</b>. Việc này chỉ đổi web đang hiện; nội dung trong app vẫn là bản mới, nên lần đăng sau sẽ lên bản mới.</>,
    ],
    links: [HOME],
  },
  {
    id: 'cat-noi-dung',
    title: 'App cất nội dung ở đâu',
    only: 'app',
    notes: [
      <>App tự cất mọi thứ, kể cả bản nháp, lên kho riêng mỗi 10 phút, khi đăng và khi thoát.</>,
      <>Muốn cất ngay: menu <b>DeeDee Studio</b> trên cùng, chọn <b>Cất nội dung ngay</b>.</>,
      <>Mỗi tháng nên giữ thêm một bản ở ổ cứng ngoài: cùng menu đó, chọn <b>Lưu bản sao toàn bộ nội dung</b>. Được một tệp zip có mọi bài, ảnh và video.</>,
      <>Mất mạng vẫn viết được. Có mạng lại app cất tiếp.</>,
      <>Tên cửa sổ ghi “chưa cất được nội dung lên mạng” thì khoan đổi sang máy khác.</>,
    ],
  },
  {
    id: 'nhieu-nguoi',
    title: 'Nhiều người cùng sửa',
    only: 'app',
    notes: [
      <>Mỗi lúc một người sửa. Người trước thoát app xong, người sau mới mở.</>,
      <>App đang mở sẵn: menu <b>DeeDee Studio</b>, chọn <b>Lấy nội dung mới nhất</b> trước khi viết.</>,
      <>Hai máy lỡ cùng sửa: app hỏi dùng bản nào, không tự gộp. Bản kia được cất riêng, muốn lấy lại thì nhờ người quản lý website.</>,
      <>Mỗi người một mã kích hoạt riêng. Đổi mã ở menu <b>DeeDee Studio</b>, <b>Đổi mã kích hoạt</b>.</>,
    ],
  },
  {
    id: 'khach-lien-he',
    title: 'Khách liên hệ',
    only: 'server',
    notes: [<>Tin khách gửi qua form nằm ở mục <b>Khách liên hệ</b>, mới nhất ở trên.</>],
    links: [['/admin/lien-he', 'Khách liên hệ']],
  },
  {
    id: 'gap-loi',
    title: 'Khi gặp lỗi',
    notes: [
      <><b>Đăng rồi mà không thấy</b>: xem mục Vừa sửa. Ghi “Nháp” hay “Chờ đăng” là còn thiếu bước. Ghi “Trên web” thì bấm <b>Xem trên web</b>; trình duyệt còn hiện bản cũ thì tải lại trang.</>,
      <><b>Báo link không dẫn tới trang nào</b>: sửa link đó rồi đăng lại.</>,
      <><b>Báo đường dẫn đã được dùng</b>: đặt đường dẫn khác.</>,
      <><b>Báo có người khác vừa lưu</b>: tải lại trang rồi sửa tiếp, để không đè lên bài của họ.</>,
      <><b>Vẫn chưa được</b>: chụp màn hình gửi người quản lý website. Đừng chụp màn hình có mã kích hoạt.</>,
    ],
  },
  {
    id: 'chua-co',
    title: 'Những việc app chưa làm',
    only: 'app',
    notes: [
      <>Xem khách gửi form liên hệ.</>,
      <>Đổi khuôn chung của trang chi tiết dự án và trang bài viết. Việc này nhờ lập trình viên.</>,
    ],
  },
]

const MODE = 'dd-guide-mode'

export function Guide({ desktop }: { desktop: boolean }) {
  const [detail, setDetail] = useState(false)
  useEffect(() => setDetail(localStorage.getItem(MODE) === 'detail'), [])
  const choose = (value: boolean) => {
    localStorage.setItem(MODE, value ? 'detail' : 'basic')
    setDetail(value)
    window.scrollTo({ top: 0 })
  }
  const topics = (detail ? [...BASIC, ...DETAIL] : BASIC).filter((t) => !t.only || (t.only === 'app') === desktop)
  return (
    <div className="dd-guide">
      <header>
        <h1>Hướng dẫn</h1>
        <div role="group" aria-label="Chế độ hướng dẫn">
          <button type="button" aria-pressed={!detail} onClick={() => choose(false)}>Cơ bản</button>
          <button type="button" aria-pressed={detail} onClick={() => choose(true)}>Chi tiết</button>
        </div>
      </header>
      <div className={detail ? 'dd-guide__body dd-guide__body--detail' : 'dd-guide__body'}>
        {detail && (
          <nav aria-label="Mục lục">
            {topics.map((t) => <a key={t.id} href={`#${t.id}`}>{t.title}</a>)}
          </nav>
        )}
        <div>
          {topics.map((t) => (
            <section key={t.id} id={t.id}>
              <h2>{t.title}</h2>
              {t.steps && <ol>{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
              {t.notes && <ul>{t.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
              {t.links && <p>{t.links.map(([href, label]) => <a key={href} href={href}>Mở {label} →</a>)}</p>}
            </section>
          ))}
          {!detail && <p>Cần kỹ hơn? <button type="button" className="dd-guide__more" onClick={() => choose(true)}>Xem hướng dẫn chi tiết</button></p>}
        </div>
      </div>
    </div>
  )
}
