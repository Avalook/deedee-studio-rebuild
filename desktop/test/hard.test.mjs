// Long use, a full disk, and a connection that breaks in the middle of sending.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { after, test } from 'node:test'

import { client, makeEngine, online, onlineId, sh, world } from './helpers.mjs'

const cleanup = []
after(async () => {
  for (const work of cleanup.reverse()) await work()
})
const firstPost = async (c) => (await c.call('GET', '/api/posts?limit=1&sort=slug&where[_status][equals]=published&locale=vi&depth=0')).json.docs[0]
const write = (c, id, title) => c.call('PATCH', `/api/posts/${id}?locale=vi`, { title, _status: 'published' })
const megabytes = (folder) => Number(sh('du', '-sm', folder).split('\t')[0])

/** A Git server over HTTP that hangs up after `limit` bytes of an upload. */
async function gitServer(root) {
  const state = { limit: Infinity, cut: 0 }
  const backend = path.join(sh('git', '--exec-path'), 'git-http-backend')
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const cgi = spawn(backend, [], {
      env: { GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: decodeURIComponent(url.pathname), QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: req.headers['content-type'] ?? '', HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '', GIT_PROTOCOL: req.headers['git-protocol'] ?? '', REMOTE_USER: 'x', REMOTE_ADDR: '127.0.0.1' },
    })
    let got = 0
    req.on('data', (d) => {
      got += d.length
      if (url.pathname.endsWith('git-receive-pack') && got > state.limit) {
        state.cut++
        cgi.kill('SIGKILL')
        req.socket.destroy()
        return
      }
      cgi.stdin.write(d)
    })
    req.on('end', () => cgi.stdin.end())
    cgi.stdin.on('error', () => {})
    let head = Buffer.alloc(0)
    let sent = false
    cgi.stdout.on('data', (d) => {
      if (sent) return void res.write(d)
      head = Buffer.concat([head, d])
      const at = head.indexOf('\r\n\r\n')
      if (at < 0) return
      const headers = head.subarray(0, at).toString().split('\r\n').map((l) => l.split(/:\s*/, 2))
      res.writeHead(Number(headers.find(([k]) => k === 'Status')?.[1].slice(0, 3) ?? 200), Object.fromEntries(headers.filter(([k]) => k !== 'Status')))
      sent = true
      res.write(head.subarray(at + 4))
    })
    cgi.stdout.on('end', () => res.end())
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))) }
}

test('mạng đứt giữa lúc đang gửi: web cũ còn nguyên, gửi lại thì xong', async () => {
  const w = world()
  const server = await gitServer(w.dir)
  for (const name of ['content.git', 'pages.git']) sh('git', '-C', path.join(w.dir, name), 'config', 'http.receivepack', 'true')
  w.config.contentRemote = `${server.url}/content.git`
  w.config.pagesRemote = `${server.url}/pages.git`
  const e = makeEngine(w, 'm')
  cleanup.push(async () => (await e.stop(), await server.close(), w.end()))
  await e.start()
  await e.take()
  const c = await client(e)
  server.state.limit = 20 * 1024 * 1024
  const cut = await c.job('publish')
  assert.equal(cut.status, 'failed')
  assert.equal(server.state.cut, 1)
  assert.match(cut.error, /Không kết nối được/)
  assert.equal(online(w, 'index.html'), null)
  server.state.limit = Infinity
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  assert.equal(onlineId(w), release.id)
})

test('ổ đĩa đầy: báo rõ, không hỏng nội dung, dọn chỗ xong thì chạy tiếp', async () => {
  const w = world()
  const image = path.join(w.dir, 'disk.sparseimage')
  sh('hdiutil', 'create', '-quiet', '-size', '2g', '-fs', 'APFS', '-volname', `dd-day-${process.pid}`, '-type', 'SPARSE', image)
  sh('hdiutil', 'attach', '-quiet', '-nobrowse', image)
  const disk = `/Volumes/dd-day-${process.pid}`
  const e = makeEngine(w, 'm', { data: path.join(disk, 'app') })
  cleanup.push(async () => (await e.stop(), sh('hdiutil', 'detach', '-quiet', '-force', disk), w.end()))
  await e.start()
  await e.take()
  const c = await client(e)
  const first = await c.job('publish')
  assert.equal(first.status, 'live', first.error)
  const post = await firstPost(c)
  // Fill it up, down to the last few megabytes.
  const ballast = path.join(disk, 'ballast')
  sh('sh', '-c', `dd if=/dev/zero of='${ballast}' bs=1m 2>/dev/null || true`)
  truncateSync(ballast, statSync(ballast).size - 4 * 1024 * 1024)
  const failed = await c.job('publish').catch((error) => ({ status: 'failed', error: error.message }))
  assert.equal(failed.status, 'failed')
  assert.match(failed.error, /Ổ đĩa đã đầy|500/)
  console.log('   báo:', failed.error?.split('\n')[0].slice(0, 160))
  assert.equal(onlineId(w), first.id)
  rmSync(ballast)
  const again = makeEngine(w, 'm', { data: path.join(disk, 'app') })
  await e.stop()
  await again.start()
  try {
    const c2 = await client(again)
    assert.equal((await firstPost(c2)).title, post.title)
    const release = await c2.job('publish')
    assert.equal(release.status, 'live', release.error)
  } finally {
    await again.stop()
  }
})

test('sửa rồi đăng 15 lần liền: không chậm dần, không phình bộ nhớ hay ổ đĩa', async () => {
  const w = world()
  const e = makeEngine(w, 'm')
  cleanup.push(async () => (await e.stop(), w.end()))
  await e.start()
  await e.take()
  const c = await client(e)
  const post = await firstPost(c)
  const times = []
  const memory = () => Math.round(Number(sh('ps', '-o', 'rss=', '-p', String(e.admin.pid))) / 1024)
  let start
  for (let i = 0; i < 16; i++) {
    assert.equal((await write(c, post.id, `Lần ${i}`)).status, 200)
    const release = await c.job('publish')
    assert.equal(release.status, 'live', release.error)
    times.push(release.durationMs)
    if (i === 3) start = { memory: memory(), git: megabytes(path.join(e.contentDir, '.git')), pages: megabytes(path.join(e.var, 'pages.git')) }
  }
  const end = { memory: memory(), git: megabytes(path.join(e.contentDir, '.git')), pages: megabytes(path.join(e.var, 'pages.git')) }
  console.log(`   lần đầu ${times[0]} ms, các lần sau ${times.slice(1).join(' ')}`)
  console.log(`   sau 4 lần ${JSON.stringify(start)}, sau 16 lần ${JSON.stringify(end)}`)
  const mean = (list) => list.reduce((a, b) => a + b) / list.length
  assert.ok(mean(times.slice(-4)) < mean(times.slice(2, 6)) * 1.5)
  assert.ok(end.memory < start.memory * 2 + 200)
  assert.ok(readdirSync(path.join(e.var, 'releases')).length <= 11)
  assert.ok(online(w, `post/${post.slug}/index.html`).includes('Lần 15'))
  // What the saves added is mostly the same text again: packing gives it back.
  assert.equal(await e.store.tidy(1000), true)
  const packed = megabytes(path.join(e.contentDir, '.git'))
  console.log(`   nén kho: ${end.git} MB -> ${packed} MB`)
  assert.ok(packed < end.git)
  assert.equal(await e.compare(), 'same')
})

test('tệp quá 99 MB: báo tên tệp, web cũ còn nguyên', async () => {
  const { makePagesCopy } = await import('../../services/publisher/pages.mjs')
  const w = world()
  cleanup.push(() => w.end())
  const site = path.join(w.dir, 'site')
  sh('mkdir', '-p', site)
  writeFileSync(path.join(site, 'index.html'), '<!doctype html><html lang="vi"><head></head><body></body></html>')
  sh('mkfile', '-n', '100m', path.join(site, 'phim.mp4'))
  await assert.rejects(makePagesCopy({ from: site, to: path.join(w.dir, 'copy'), url: 'https://a.github.io/b', id: 'x' }), /phim\.mp4/)
  assert.ok(!existsSync(path.join(w.dir, 'copy/release.json')))
})
