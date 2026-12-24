// Turns a published site folder into a view-only copy that works under a sub-address such as GitHub Pages.
//   node deploy/pages-preview.mjs <site folder> <new empty folder> <https://owner.github.io/repo>
// The app does the same by itself on every "Đăng website"; this is for doing it by hand from a server's site.
import { existsSync } from 'node:fs'

import { makePagesCopy } from '../services/publisher/pages.mjs'

const [from, to, url] = process.argv.slice(2)
if (!url) throw new Error('Cần: <thư mục web> <thư mục mới> <địa chỉ>')
if (existsSync(to)) throw new Error(`${to} đã có sẵn`)
const { pages } = await makePagesCopy({ from, to, url, id: 'preview', skip: ['khuyen-mai-mau', 'khuyen-mai-tu-dung'] })
console.log(`${pages} trang, địa chỉ ${url.replace(/\/$/, '')}/`)
