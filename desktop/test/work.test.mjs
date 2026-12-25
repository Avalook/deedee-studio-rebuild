// A working day in the app: first start, write, add a picture, preview, publish, go back, carry on elsewhere.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { client, makeEngine, online, onlineId, sh, SITE_URL, WIN, world } from './helpers.mjs'

const w = world()
const one = makeEngine(w, 'may-1')
const two = makeEngine(w, 'may-2')
const mark = `Bài thử ${Date.now().toString(36)}`
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUqwAAAABJRU5ErkJggg==', 'base64')
let c
let post
let first
let picture

before(async () => {
  await one.start()
})
after(async () => {
  await Promise.all([one.stop(), two.stop()])
  w.end()
})

test('máy trắng: lấy được toàn bộ nội dung', async () => {
  assert.equal(await one.compare(), 'first')
  await one.take()
  assert.equal(await one.compare(), 'same', 'lấy về rồi cất lại phải giống hệt từng chữ')
  c = await client(one)
  const posts = await c.call('GET', '/api/posts?limit=1&sort=slug&where[_status][equals]=published&locale=vi&depth=0')
  assert.ok(posts.json.totalDocs > 100)
  post = posts.json.docs[0]
})

test('đăng lần đầu: đủ trang, đúng địa chỉ, không để lọt địa chỉ của máy', async () => {
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  first = release.id
  assert.ok(release.pageCount > 400)
  assert.equal(onlineId(w), first)
  const home = online(w, 'index.html')
  assert.ok(home.includes('noindex'))
  assert.ok(home.includes('/deedee/_assets/'))
  assert.ok(!/(?:href|src)="\/(?!deedee\/|\/)/.test(home), 'còn đường dẫn chưa đổi')
  const files = sh('git', '-C', path.join(w.dir, 'pages.git'), 'ls-tree', '-r', '--name-only', 'gh-pages').split('\n')
  assert.ok(files.includes('404.html') && files.includes('.nojekyll') && files.includes('en/index.html'))
  let leaks = ''
  try {
    leaks = sh('git', '-C', path.join(w.dir, 'pages.git'), 'grep', '-lE', '127\\.0\\.0\\.1|localhost|/Users/|[A-Z]:[/\\\\](Users|a)[/\\\\]', 'gh-pages', '--', '*.html', '*.js', '*.css', '*.json')
  } catch {
    /* git grep ends with 1 when nothing matches */
  }
  assert.equal(leaks, '')
})

test('sửa bài, tải ảnh: chưa đăng thì khách chưa thấy, xem trước thì thấy', async () => {
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), 'Ảnh thử Đẹp.png')
  form.append('_payload', JSON.stringify({ alt: 'thử' }))
  const up = await c.call('POST', '/api/media', form)
  assert.equal(up.status, 201, up.text)
  picture = up.json.doc
  assert.ok(existsSync(path.join(one.contentDir, 'media', picture.filename)))
  const saved = await c.call('PATCH', `/api/posts/${post.id}?locale=vi&draft=true`, { title: mark, cover: picture.id, _status: 'draft' })
  assert.equal(saved.status, 200, saved.text)
  const preview = await c.job('preview')
  assert.equal(preview.status, 'ready', preview.error)
  const { previewUrl } = await c.status()
  const token = new URL(previewUrl).searchParams.get('token')
  const page = await fetch(`${one.previewOrigin}/post/${post.slug}/`, { headers: { Cookie: `dd_preview=${token}` } })
  assert.equal(page.status, 200)
  assert.ok((await page.text()).includes(mark))
  assert.equal(onlineId(w), first)
  assert.ok(!online(w, `post/${post.slug}/index.html`).includes(mark))
})

test('duyệt và đăng: khách thấy bài mới, ảnh mới', async () => {
  const saved = await c.call('PATCH', `/api/posts/${post.id}?locale=vi`, { title: mark, cover: picture.id, _status: 'published' })
  assert.equal(saved.status, 200, saved.text)
  const started = Date.now()
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  console.log(`   đăng trong ${Date.now() - started} ms`)
  assert.ok(Date.now() - started < (WIN ? 180_000 : 40_000))
  assert.equal(onlineId(w), release.id)
  assert.ok(online(w, `post/${post.slug}/index.html`).includes(mark))
  assert.ok(online(w, `media/${picture.filename}`) !== null)
  assert.equal((await c.status()).siteUrl, `${SITE_URL}/`)
})

test('quay lại bản trước: khách thấy bản cũ, nội dung đang viết còn nguyên', async () => {
  const release = await c.job('rollback', { releaseId: first })
  assert.equal(release.status, 'ready', release.error)
  assert.equal(onlineId(w), first)
  assert.ok(!online(w, `post/${post.slug}/index.html`).includes(mark))
  assert.equal((await c.call('GET', `/api/posts/${post.id}?locale=vi&depth=0`)).json.title, mark)
})

test('máy thứ hai mở lên có đủ bài và ảnh vừa sửa ở máy thứ nhất', async () => {
  await one.save()
  await two.start()
  assert.equal(await two.compare(), 'first')
  await two.take()
  const c2 = await client(two)
  assert.equal((await c2.call('GET', `/api/posts/${post.id}?locale=vi&depth=0`)).json.title, mark)
  const file = await fetch(new URL(new URL(picture.url, two.origin).pathname, two.origin))
  assert.equal(file.status, 200)
  // A number handed out twice would make new versions fail.
  const again = await c2.call('PATCH', `/api/posts/${post.id}?locale=vi`, { title: `${mark} 2` })
  assert.equal(again.status, 200, again.text)
  const made = await c2.call('POST', '/api/posts?locale=vi', { title: 'Bài mới máy hai', slug: `bai-moi-${Date.now()}`, _status: 'draft' })
  assert.equal(made.status, 201, made.text)
})

test('tắt mở lại: không mất gì, cùng địa chỉ, tự đăng nhập được', async () => {
  const origin = one.origin
  await one.stop()
  const again = makeEngine(w, 'may-1')
  const started = Date.now()
  await again.start()
  try {
    // GitHub's Windows machines are slow, with two cores and a scanner that looks at every file.
    assert.ok(Date.now() - started < (WIN ? 60_000 : 15_000), `${Date.now() - started} ms`)
    assert.equal(again.origin, origin)
    const c3 = await client(again)
    assert.equal((await c3.call('GET', `/api/posts/${post.id}?locale=vi&depth=0`)).json.title, mark)
    assert.equal((await c3.status()).releases.length >= 4, true)
  } finally {
    await again.stop()
  }
})
