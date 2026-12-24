// Nobody's writing gets lost: every case here once did lose something, or kept the app from opening.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { gitServer } from './git-server.mjs'
import { client, logOf, makeEngine, online, sh, sleep, world } from './helpers.mjs'

const posts = async (c) => (await c.call('GET', '/api/posts?limit=4&sort=slug&where[_status][equals]=published&locale=vi&depth=0')).json.docs
const rename = (c, id, title) => c.call('PATCH', `/api/posts/${id}?locale=vi`, { title, _status: 'published' })
const titleOf = async (c, id) => (await c.call('GET', `/api/posts/${id}?locale=vi&depth=0`)).json.title
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUqwAAAABJRU5ErkJggg==', 'base64')

/** Two machines with the same content. */
async function pair(work) {
  const w = world()
  const one = makeEngine(w, 'a')
  const two = makeEngine(w, 'b')
  try {
    await Promise.all([one.start().then(() => one.take()), two.start().then(() => two.take())])
    const store = path.join(w.dir, 'content.git')
    await work({ w, one, two, c1: await client(one), c2: await client(two), saved: (ref, file = 'posts_locales') => sh('git', '-C', store, 'show', `${ref}:data/${file}.jsonl`), branches: () => sh('git', '-C', store, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/may-nay-*').split('\n').filter(Boolean) })
  } finally {
    await Promise.allSettled([one.stop(), two.stop()])
    w.end()
  }
}

test('lần tải đầu bị cắt, Git còn chạy ngầm: mở lại vẫn tải xong', async () => {
  const w = world()
  sh('git', '-C', path.join(w.dir, 'content.git'), 'config', 'http.receivepack', 'true')
  const server = await gitServer(w.dir)
  const seen = []
  const config = { ...w.config, contentRemote: `${server.url}/content.git` }
  let e = makeEngine(w, 'x', { config })
  try {
    server.state.slow = true
    await e.start()
    const first = e.take().then(() => 'xong', () => 'hỏng')
    const git = path.join(e.contentDir, '.git')
    while (!existsSync(path.join(git, 'shallow.lock'))) await sleep(100)
    await sleep(1500)
    const pid = Number(readFileSync(path.join(git, 'deedee-git.pid'), 'utf8'))
    // The app dies, its Git does not: a second engine comes while the first download still holds its lock.
    e.stopping = true
    for (const child of e.children) child.kill('SIGKILL')
    server.state.slow = false
    e = makeEngine(w, 'x', { config, onStatus: (text) => seen.push(text) })
    await e.start()
    assert.throws(() => process.kill(pid, 0), 'Git cũ phải dừng')
    assert.equal(await first, 'hỏng')
    assert.equal(await e.compare(), 'first')
    await e.take()
    assert.ok((await posts(await client(e))).length)
    assert.ok(seen.some((text) => /\d+%/.test(text)), 'phải thấy đã tải được bao nhiêu')
    // Leaving during a download leaves nothing behind either.
    server.state.slow = true
    const again = makeEngine(w, 'y', { config })
    await again.start()
    const cut = again.take().catch(() => 'cắt')
    while (!existsSync(path.join(again.contentDir, '.git/shallow.lock'))) await sleep(100)
    await again.stop()
    assert.equal(await cut, 'cắt')
    server.state.slow = false
    const last = makeEngine(w, 'y', { config })
    await last.start()
    await last.take()
    await last.stop()
  } finally {
    await e.stop()
    await server.close()
    w.end()
  }
})

test('sửa bài đúng lúc đang lấy nội dung: máy đã nhận lưu thì không mất', () =>
  pair(async ({ one, two, c1, c2 }) => {
    const [p, q] = await posts(c1)
    for (const wait of [0, 50, 150, 300, 450, 600, 900, 1300]) {
      await rename(c1, p.id, `A ${wait}`)
      await one.save()
      const title = `B giữa chừng ${wait}`
      const taking = two.take()
      await sleep(wait)
      const answer = await rename(c2, q.id, title)
      await taking
      assert.equal(await titleOf(c2, p.id), `A ${wait}`)
      const local = sh('git', '-C', two.contentDir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n')
      const where = (await titleOf(c2, q.id)) === title ? 'đang dùng' : local.find((name) => sh('git', '-C', two.contentDir, 'show', `${name}:data/posts_locales.jsonl`).includes(title))
      console.log(`   sửa sau ${wait} ms: trả lời ${answer.status}, bài ở: ${where}`)
      if (answer.status === 200) assert.ok(where, `mất bài sửa sau ${wait} ms`)
      await two.save()
      await one.take()
    }
  }))

test('bấm đăng đúng lúc đang lấy nội dung: web không lùi về nội dung cũ', () =>
  pair(async ({ w, one, two, c1, c2 }) => {
    const [p] = await posts(c1)
    for (const wait of [20, 150, 500]) {
      const title = `Bản mới ${wait}`
      await rename(c1, p.id, title)
      const first = await c1.job('publish')
      assert.equal(first.status, 'live', first.error)
      const taking = two.take()
      await sleep(wait)
      const second = await c2.job('publish')
      await taking
      assert.equal(second.status, 'live', second.error)
      assert.ok(online(w, `post/${p.slug}/index.html`).includes(title), `lùi về bản cũ sau ${wait} ms`)
      await one.compare()
    }
  }))

test('lấy nội dung hỏng giữa chừng: không ai mất bài, lần sau lấy được', () =>
  pair(async ({ one, two, c1, c2, saved, branches }) => {
    const [p, , r] = await posts(c1)
    const form = new FormData()
    form.append('file', new Blob([PNG], { type: 'image/png' }), 'anh-moi-cua-a.png')
    form.append('_payload', JSON.stringify({ alt: 'a' }))
    assert.equal((await c1.call('POST', '/api/media', form)).status, 201)
    await rename(c1, p.id, 'A viết')
    await one.save()
    const old = await titleOf(c2, p.id)
    const media = path.join(two.contentDir, 'media')
    chmodSync(media, 0o555)
    await assert.rejects(two.take())
    chmodSync(media, 0o755)
    assert.equal(await titleOf(c2, p.id), old)
    await rename(c2, r.id, 'B viết sau lỗi')
    await assert.rejects(two.save(), (error) => error.kind === 'behind')
    assert.ok(saved('main').includes('A viết'))
    assert.ok(saved('main', 'media').includes('anh-moi-cua-a'))
    // The same after a restart.
    await two.stop()
    const again = makeEngine(two.world ?? { machine: () => two.data, config: two.config }, 'b')
    try {
      await again.start()
      const c = await client(again)
      assert.equal(await titleOf(c, r.id), 'B viết sau lỗi')
      assert.equal(await again.compare(), 'conflict')
      const { kept } = await again.take()
      assert.equal(await titleOf(c, p.id), 'A viết')
      const list = (await c.call('GET', '/api/media?limit=1&sort=-createdAt&depth=0')).json.docs
      assert.ok(existsSync(path.join(media, list[0].filename)))
      // The version set aside does not stay on this machine only.
      assert.ok(branches().includes(kept))
      assert.ok(saved(kept).includes('B viết sau lỗi'))
    } finally {
      await again.stop()
    }
  }))

test('ảnh cùng tên ở hai máy, lấy về dở dang: ảnh máy này trở lại, không báo sửa nhầm', () =>
  pair(async ({ w, one, two, c1 }) => {
    const upload = async (c, name, extra) => {
      const form = new FormData()
      form.append('file', new Blob([PNG, extra], { type: 'image/png' }), name)
      form.append('_payload', JSON.stringify({ alt: extra }))
      const r = await c.call('POST', '/api/media', form)
      assert.equal(r.status, 201)
      return r.json.doc.filename
    }
    const bytes = (e, name) => readFileSync(path.join(e.contentDir, 'media', name), 'latin1')
    const store = path.join(w.dir, 'content.git')
    const kill = async (e) => {
      e.stopping = true
      for (const child of e.children) child.kill('SIGKILL')
      const next = makeEngine(w, 'b')
      await next.start()
      return next
    }
    /** Stops at the worst moment: the other machine's pictures are in the folder, its rows are not yet. */
    const cutOff = async (e, name) => {
      const taking = e.take().then(() => 'xong', () => 'cắt')
      for (const until = Date.now() + 30_000; !existsSync(path.join(e.contentDir, 'media', name)) && Date.now() < until; ) await sleep(1)
      const next = await kill(e)
      assert.equal(await taking, 'cắt', 'phải cắt được giữa chừng')
      return next
    }
    let b = two
    try {
      // Nothing written here: afterwards this machine is only behind.
      await upload(c1, 'zz-moi.png', 'A mới')
      await one.save()
      b = await cutOff(b, 'zz-moi.png')
      assert.equal(await b.compare(), 'behind')
      await b.take()

      // The same name on both, and the load is cut off.
      const c = await client(b)
      const name = await upload(c, 'dsc_850.png', 'của B')
      assert.equal(await upload(c1, 'dsc_850.png', 'của A'), name)
      await upload(c1, 'zz-sau.png', 'A sau')
      await one.save()
      const mine = bytes(b, name)
      b = await cutOff(b, 'zz-sau.png')
      assert.equal(bytes(b, name), mine)
      assert.ok(!existsSync(path.join(b.contentDir, 'media/zz-sau.png')))
      assert.equal(await b.compare(), 'conflict')

      // The same, refused because the other machine has a newer app.
      const good = sh('git', '-C', store, 'rev-parse', 'main')
      const copy = path.join(w.dir, 'ban-moi')
      sh('git', 'clone', '-q', store, copy)
      const manifest = JSON.parse(readFileSync(path.join(copy, 'manifest.json'), 'utf8'))
      manifest.migrations.push('29990101_new')
      writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(manifest))
      sh('git', '-C', copy, '-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'app mới hơn')
      sh('git', '-C', copy, 'push', '-q', 'origin', 'HEAD:main')
      await assert.rejects(b.take(), /cập nhật ứng dụng/)
      assert.equal(bytes(b, name), mine)
      sh('git', '-C', store, 'update-ref', 'refs/heads/main', good)
      await b.keepMine()
      assert.equal(sh('git', '-C', store, 'rev-parse', `main:media/${name}`), sh('git', 'hash-object', '--no-filters', path.join(b.contentDir, 'media', name)))
      assert.equal(bytes(b, name), mine)
    } finally {
      await b.stop()
    }
  }))

test('nội dung đã vào mà sổ ghi chưa kịp: lần cất sau vẫn đủ bài hai bên', () =>
  pair(async ({ one, two, c1, c2, saved }) => {
    const [p, , r] = await posts(c1)
    await rename(c1, p.id, 'A trước')
    await one.save()
    const jam = path.join(two.contentDir, '.git/refs/heads/main.lock')
    writeFileSync(jam, '')
    await two.take()
    assert.equal(await titleOf(c2, p.id), 'A trước')
    await rename(c2, r.id, 'B sau')
    await assert.rejects(two.save())
    rmSync(jam)
    await two.save()
    assert.ok(saved('main').includes('A trước'))
    assert.ok(saved('main').includes('B sau'))
  }))

test('kho dữ liệu chết khi đang bận: mở lại ngay vẫn được', async () => {
  const w = world()
  let e = makeEngine(w, 'a')
  try {
    await e.start()
    await e.take()
    const { default: pg } = await import(pathToFileURL(path.join(e.root, 'services/publisher/node_modules/pg/lib/index.js')).href)
    const busy = new pg.Client({ connectionString: e.databaseUrl })
    busy.on('error', () => {})
    await busy.connect()
    // Some four seconds of work during which this part of the database does not notice that the rest is gone.
    busy.query('select count(*) from generate_series(1, 60000000)').catch(() => {})
    await sleep(500)
    e.stopping = true
    for (const child of e.children) child.kill('SIGKILL')
    e = makeEngine(w, 'a')
    await e.start()
    assert.ok((await posts(await client(e))).length)
    console.log('   nhật ký:', (logOf(e, 'database').match(/FATAL: .*/g) ?? []).slice(0, 2).join(' | '))
  } finally {
    await e.stop()
    w.end()
  }
})

test('bí mật chỉ tới nơi cần; trang lạ không khoá được app', async () => {
  const w = world()
  const e = makeEngine(w, 'a', { token: 'github_pat_THUTHUTHUTHU1234567890' })
  try {
    await e.start()
    await e.take()
    const secrets = [e.token, e.password, e.keys.secret, e.dbPassword]
    const env = (pid) => sh('ps', 'eww', '-o', 'command=', '-p', String(pid))
    assert.ok(!secrets.some((s) => env(e.site.pid).includes(s)), 'phần web trên máy')
    const c = await client(e)
    const publishing = c.job('publish')
    // ps writes Vietnamese letters its own way, so look for the random end of the folder's name.
    const mine = w.dir.slice(-6)
    let build = ''
    for (const until = Date.now() + 60_000; !build && Date.now() < until; await sleep(50)) {
      const pids = sh('sh', '-c', 'pgrep -f "astro.mjs build" || true').split('\n').filter(Boolean)
      build = pids.find((pid) => sh('sh', '-c', `ps eww -o command= -p ${pid} || true`).includes(mine)) ?? ''
    }
    assert.ok(build, 'không bắt được lúc dựng web')
    assert.ok(!secrets.some((s) => env(build).includes(s)), 'phần dựng web')
    assert.equal((await publishing).status, 'live')
    for (let i = 0; i < 15; i++) {
      const r = await fetch(`${e.origin}/api/users/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' }, body: JSON.stringify({ email: 'app@deedee.local', password: `sai-${i}` }) })
      assert.ok(r.status >= 400)
    }
    await client(e)
  } finally {
    await e.stop()
    w.end()
  }
})
