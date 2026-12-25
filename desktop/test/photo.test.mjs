// Photos straight from an iPhone (HEIC): the app has to turn them into something every browser shows.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { client, makeEngine, sh, world } from './helpers.mjs'

const w = world()
const one = makeEngine(w, 'may-1')
let c

/** A 2000x1200 photo in HEIC, made by macOS from one of its own pictures. */
const photo = () => {
  const file = path.join(w.dir, 'IMG_0001.HEIC')
  const source = sh('find', '/System/Library/Desktop Pictures', '-name', '*.heic', '-size', '+100k').split('\n')[0]
  sh('/usr/bin/sips', '-s', 'format', 'heic', '-z', '1200', '2000', source, '--out', file)
  return readFileSync(file)
}
const upload = (data, name, type) => {
  const form = new FormData()
  form.append('file', new Blob([data], { type }), name)
  form.append('_payload', JSON.stringify({ alt: 'thử' }))
  return c.call('POST', '/api/media', form)
}

before(async () => {
  await one.start()
  await one.compare()
  await one.take()
  c = await client(one)
})
after(async () => {
  await one.stop()
  w.end()
})

test('ảnh iPhone: thành JPEG, có đủ bản nhỏ, mở được', async () => {
  const data = photo()
  assert.equal(data.toString('latin1', 4, 8), 'ftyp', 'ảnh dùng để thử phải là HEIC')
  const up = await upload(data, 'IMG_0001.HEIC', 'image/heic')
  assert.equal(up.status, 201, up.text)
  const { doc } = up.json
  assert.equal(doc.filename, 'img_0001.jpg')
  assert.equal(doc.mimeType, 'image/jpeg')
  assert.deepEqual([doc.width, doc.height], [2000, 1200])
  for (const size of ['w480', 'w960', 'w1600']) assert.ok(doc.sizes[size].filename, `thiếu bản ${size}`)
  const stored = readFileSync(path.join(one.contentDir, 'media', doc.filename))
  assert.equal(stored.toString('hex', 0, 3), 'ffd8ff')
  assert.ok(!stored.includes('Exif'), 'còn thông tin máy / nơi chụp')
})

test('ảnh iPhone mang tên .jpg vẫn được đổi', async () => {
  const up = await upload(photo(), 'anh.jpg', 'image/jpeg')
  assert.equal(up.status, 201, up.text)
  assert.equal(up.json.doc.width, 2000)
})

test('tệp HEIC hỏng: báo bằng lời dễ hiểu, không lưu gì', async () => {
  const up = await upload(photo().subarray(0, 400), 'hong.heic', 'image/heic')
  assert.equal(up.status, 400, up.text)
  assert.match(up.text, /Hãy lưu ảnh thành JPG/)
  assert.equal((await c.call('GET', '/api/media?where[filename][contains]=hong')).json.totalDocs, 0)
})
