// Vietnamese for the GrapesJS interface: its own locale file plus the words that file leaves in English.
// @ts-expect-error grapesjs ships this locale without types
import base from 'grapesjs/locale/vi.mjs'

const properties = {
  width: 'Rộng', height: 'Cao', 'min-height': 'Cao tối thiểu', 'max-width': 'Rộng tối đa', margin: 'Lề ngoài', padding: 'Lề trong', gap: 'Khoảng cách',
  'margin-top': 'Trên', 'margin-right': 'Phải', 'margin-bottom': 'Dưới', 'margin-left': 'Trái',
  'padding-top': 'Trên', 'padding-right': 'Phải', 'padding-bottom': 'Dưới', 'padding-left': 'Trái',
  'font-family': 'Phông chữ', 'font-size': 'Cỡ chữ', 'font-weight': 'Độ đậm', 'line-height': 'Giãn dòng', 'letter-spacing': 'Giãn chữ', color: 'Màu chữ', 'text-align': 'Căn chữ',
  position: 'Kiểu vị trí', top: 'Cách trên', left: 'Cách trái', 'z-index': 'Thứ tự lớp',
  'background-color': 'Màu nền', 'border-radius': 'Bo góc', border: 'Viền', 'box-shadow': 'Đổ bóng', opacity: 'Độ mờ',
  display: 'Kiểu hiển thị', 'flex-direction': 'Hướng xếp', 'justify-content': 'Dồn theo chiều ngang', 'align-items': 'Căn theo chiều dọc', order: 'Thứ tự',
}

export const vi = {
  ...base,
  domComponents: {
    names: {
      ...base.domComponents.names,
      '': 'Hộp', wrapper: 'Cả trang', text: 'Chữ', image: 'Ảnh', link: 'Liên kết', textnode: 'Đoạn chữ', default: 'Hộp',
    },
  },
  selectorManager: { ...base.selectorManager, label: 'Nhóm kiểu', selected: 'Đang chọn', emptyState: 'Bình thường', states: { hover: 'Khi rê chuột', active: 'Khi bấm', 'nth-of-type(2n)': 'Dòng chẵn' } },
  styleManager: { ...base.styleManager, empty: 'Chọn một phần tử để chỉnh kiểu', layer: 'Lớp', fileButton: 'Chọn ảnh', properties: { ...base.styleManager.properties, ...properties } },
  traitManager: {
    empty: 'Phần này không có thiết lập riêng',
    label: 'Thiết lập',
    traits: {
      // By trait name: no "title" here, business blocks have a heading called exactly that.
      labels: { id: 'Mã phần tử', alt: 'Mô tả ảnh', href: 'Đường dẫn', target: 'Mở ở' },
      attributes: { id: { placeholder: '' }, alt: { placeholder: 'ví dụ: poster phim' }, title: { placeholder: '' }, href: { placeholder: 'ví dụ: /lien-he' } },
      options: { target: { false: 'Cùng cửa sổ', _blank: 'Cửa sổ mới' } },
    },
  },
}
