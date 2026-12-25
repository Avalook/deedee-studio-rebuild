// Makes starting content for the tests out of what is public anyway: the texts of the old website in
// apps/web/fixtures/snapshot.json, with plain coloured pictures in place of the real ones.
// The real content repository is private and must never get onto a machine that others can look into.
//   DD_TEST_BUILD=... node test/make-seed.mjs <new folder for the bare repository>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { Engine } from '../src/engine.mjs'
import { BUILD, client } from './helpers.mjs'

const target = path.resolve(process.argv[2] ?? '')
if (!process.argv[2] || existsSync(target)) throw new Error('Cần đường dẫn của một thư mục chưa có.')
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { default: sharp } = await import(pathToFileURL(createRequire(path.join(BUILD, 'cms/apps/cms/server.js')).resolve('sharp')).href)
const work = mkdtempSync(path.join(tmpdir(), 'dd-seed-'))

const { media } = JSON.parse(readFileSync(path.join(repo, 'apps/web/fixtures/snapshot.json'), 'utf8'))
const pictures = path.join(work, 'pictures')
const queue = Object.values(media)
let count = 0
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const file = path.join(pictures, m.url.replace(/^\/media\//, ''))
      mkdirSync(path.dirname(file), { recursive: true })
      // The beginning of an MP4, enough to be recognised as one.
      if (m.kind === 'video') writeFileSync(file, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom\0\0\x02\0isommp42', 'latin1'), Buffer.alloc(2000)]))
      else {
        const hue = (count++ * 47) % 256
        await sharp({ create: { width: m.width, height: m.height, channels: 3, background: { r: hue, g: 255 - hue, b: 140 } } }).toFile(file)
      }
    }
  }),
)
console.log(`${count} ảnh giả`)

execFileSync('git', ['init', '-q', '--bare', '-b', 'main', target])
const engine = new Engine({ resources: BUILD, data: path.join(work, 'app'), config: { contentRemote: pathToFileURL(target).href, siteUrl: 'https://example.github.io/deedee' }, onStatus: console.log })
try {
  await engine.start()
  // scripts/seed.mjs signs in with the accounts that it finds here.
  const account = path.join(work, 'account')
  mkdirSync(account)
  const line = (role, email, password) => `${role} ${email} ${password}`
  writeFileSync(path.join(account, 'ACCOUNTS.local.txt'), [line('admin', 'app@deedee.local', engine.password), line('editor', 'editor@deedee.test', engine.keys.secret), line('designer', 'designer@deedee.test', engine.keys.secret)].join('\n'))
  execFileSync(process.execPath, [path.join(repo, 'scripts/seed.mjs'), '--media', pictures], { stdio: 'inherit', env: { ...process.env, CMS_URL: engine.origin, DD_VAR: account } })
  // The real pages were moved to the drag-and-drop studio long ago.
  execFileSync(process.execPath, [path.join(repo, 'scripts/pages-to-studio.mjs'), '--write'], { stdio: 'inherit', env: { ...process.env, CMS_URL: engine.origin, DD_VAR: account } })
  await engine.save('Nội dung để thử')
  // It has to be good enough to go online.
  const release = await (await client(engine)).job('preview')
  if (release.status !== 'ready') throw new Error(release.error)
  console.log(`Xem trước được ${release.pageCount} trang.\n${release.log?.slice(-600)}`)
} finally {
  await engine.stop()
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
