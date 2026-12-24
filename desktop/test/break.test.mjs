// Things that go wrong: no network, wrong activation code, the power goes, two people at once, files that are too big.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { after, before, test } from 'node:test'

import { client, makeEngine, onlineId, sh, sleep, world } from './helpers.mjs'

const w = world()
let one = makeEngine(w, 'may-1')
const two = makeEngine(w, 'may-2')
let c
let live
const post = async (who) => (await who.call('GET', '/api/posts?limit=1&sort=slug&where[_status][equals]=published&locale=vi&depth=0')).json.docs[0]
const rename = async (who, id, title) => {
  const r = await who.call('PATCH', `/api/posts/${id}?locale=vi`, { title, _status: 'published' })
  assert.equal(r.status, 200, r.text)
}
const titleOf = async (who, id) => (await who.call('GET', `/api/posts/${id}?locale=vi&depth=0`)).json.title
async function restart(config = w.config, options = {}) {
  await one.stop()
  one = makeEngine(w, 'may-1', { config, ...options })
  await one.start()
  c = await client(one)
}

before(async () => {
  await one.start()
  await one.take()
  c = await client(one)
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  live = release.id
})
after(async () => {
  await Promise.all([one.stop(), two.stop()])
  w.end()
})

test('mất mạng khi đăng: web cũ còn nguyên, báo dễ hiểu, có mạng thì đăng lại được', async () => {
  const p = await post(c)
  await restart({ ...w.config, contentRemote: 'https://127.0.0.1:9/content.git', pagesRemote: 'https://127.0.0.1:9/pages.git' })
  await rename(c, p.id, 'Viết lúc mất mạng')
  const failed = await c.job('publish')
  assert.equal(failed.status, 'failed')
  assert.match(failed.error, /Không kết nối được/)
  assert.equal(onlineId(w), live)
  const { releases } = await c.status()
  assert.equal(releases.find((r) => r.status === 'live').id, live)
  await restart()
  assert.equal(await titleOf(c, p.id), 'Viết lúc mất mạng')
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  assert.equal(onlineId(w), release.id)
  live = release.id
})

test('cất được nội dung nhưng gửi web hỏng: web cũ còn nguyên, lần sau đăng tiếp', async () => {
  await restart({ ...w.config, pagesRemote: 'https://127.0.0.1:9/pages.git' })
  const failed = await c.job('publish')
  assert.equal(failed.status, 'failed')
  assert.equal(onlineId(w), live)
  await restart()
  const release = await c.job('publish')
  assert.equal(release.status, 'live', release.error)
  live = release.id
})

test('mã kích hoạt không lọt ra lỗi, nhật ký hay ổ đĩa', async () => {
  const token = 'github_pat_THUTHUTHUTHU1234567890'
  const encoded = Buffer.from(`x-access-token:${token}`).toString('base64')
  await restart({ ...w.config, contentRemote: 'https://127.0.0.1:9/content.git' }, { token })
  const failed = await c.job('publish')
  assert.equal(failed.status, 'failed')
  assert.ok(!JSON.stringify(failed).includes(token))
  let found = ''
  try {
    found = execFileSync('grep', ['-rlE', `${token}|${encoded}`, one.data, '--exclude-dir=media', '--exclude-dir=builder'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    /* grep ends with 1 when nothing matches */
  }
  assert.equal(found, '')
  assert.ok(!process.env.DD_GIT_TOKEN)
  await restart()
})

test('tắt ngang giữa lúc đăng: mở lại vẫn chạy, web cũ hoặc mới chứ không dở dang', async () => {
  for (const wait of [700, 2500, 4200]) {
    const p = await post(c)
    await rename(c, p.id, `Tắt ngang ${wait}`)
    await c.call('POST', '/api/releases/publish', {})
    await sleep(wait)
    // Everything dies at once, as in a power cut.
    one.stopping = true
    for (const child of one.children) child.kill('SIGKILL')
    one = makeEngine(w, 'may-1')
    await one.start()
    c = await client(one)
    assert.equal(await titleOf(c, p.id), `Tắt ngang ${wait}`)
    sh('git', '-C', path.join(w.dir, 'pages.git'), 'fsck', '--connectivity-only', '--no-dangling')
    // The publisher of the old run may still be finishing; from then on everything is normal.
    for (let i = 0; existsSync(path.join(one.var, 'publish.lock')) && i < 100; i++) await sleep(200)
    const release = await c.job('publish')
    assert.equal(release.status, 'live', release.error)
    assert.equal(onlineId(w), release.id)
    live = release.id
  }
})

test('tắt ngang giữa lúc nạp nội dung: hoặc bản cũ hoặc bản mới, không lẫn, không mất', async () => {
  const other = makeEngine(w, 'may-khac')
  try {
    await one.save()
    await other.start()
    await other.take()
    const c2 = await client(other)
    const p = await post(c)
    const store = path.join(w.dir, 'content.git')
    for (const wait of [200, 700, 1200, 2000]) {
      const mine = `Của máy này ${wait}`
      const theirs = `Của máy khác ${wait}`
      await rename(c2, p.id, theirs)
      await other.save()
      await rename(c, p.id, mine)
      const taking = one.take().catch(() => null)
      await sleep(wait)
      one.stopping = true
      for (const child of one.children) child.kill('SIGKILL')
      await taking
      one = makeEngine(w, 'may-1')
      await one.start()
      c = await client(one)
      const now = await titleOf(c, p.id)
      const state = await one.compare()
      console.log(`   tắt sau ${wait} ms: còn "${now}", ${state}`)
      assert.ok([mine, theirs].includes(now))
      assert.equal(state, now === mine ? 'conflict' : 'same')
      if (now === mine) await one.take()
      assert.equal(await titleOf(c, p.id), theirs)
      const kept = sh('git', '-C', one.contentDir, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/may-nay-*').split('\n')
      assert.ok(kept.some((name) => sh('git', '-C', one.contentDir, 'show', `${name}:data/posts_locales.jsonl`).includes(mine)), 'bài của máy này phải còn ở bản cất riêng')
      await one.save()
      assert.ok(sh('git', '-C', store, 'show', 'main:data/posts_locales.jsonl').includes(theirs))
      await other.compare()
    }
  } finally {
    await other.stop()
  }
})

test('hai máy cùng sửa: máy sau được báo, không ai đè mất bài của ai', async () => {
  await one.save()
  await two.start()
  await two.take()
  const c2 = await client(two)
  const p = await post(c)
  await rename(c, p.id, 'Của máy một')
  await one.save()
  assert.equal(await two.compare(), 'behind')
  await rename(c2, p.id, 'Của máy hai')
  assert.equal(await two.compare(), 'conflict')
  const before = onlineId(w)
  const refused = await c2.job('publish')
  assert.equal(refused.status, 'failed')
  assert.match(refused.error, /Máy khác/)
  assert.equal(onlineId(w), before)
  const { kept } = await two.take()
  assert.ok(kept)
  assert.equal(await titleOf(c2, p.id), 'Của máy một')
  assert.ok(sh('git', '-C', two.contentDir, 'show', `${kept}:data/posts_locales.jsonl`).includes('Của máy hai'))
  const release = await c2.job('publish')
  assert.equal(release.status, 'live', release.error)
  // The other way round: this machine's version wins, the other one stays in the history.
  await rename(c, p.id, 'Máy một giữ bản mình')
  await rename(c2, p.id, 'Máy hai sửa tiếp')
  await two.save()
  assert.equal(await one.compare(), 'conflict')
  await one.keepMine()
  assert.equal(await two.compare(), 'behind')
  await two.take()
  assert.equal(await titleOf(c2, p.id), 'Máy một giữ bản mình')
  const log = sh('git', '-C', path.join(w.dir, 'content.git'), 'log', '--format=%H', 'main').split('\n')
  assert.ok(log.some((h) => sh('git', '-C', path.join(w.dir, 'content.git'), 'show', `${h}:data/posts_locales.jsonl`).includes('Máy hai sửa tiếp')))
  await two.stop()
})

test('kho cất rỗng hoặc hỏng: từ chối, nội dung trên máy còn nguyên', async () => {
  const p = await post(c)
  const title = await titleOf(c, p.id)
  const store = path.join(w.dir, 'content.git')
  const good = sh('git', '-C', store, 'rev-parse', 'main')
  await one.save()
  const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@x', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@x' }
  const head = sh('git', '-C', store, 'rev-parse', 'main')
  const list = sh('git', '-C', store, 'ls-tree', 'main').split('\n').filter((l) => !l.endsWith('\tdata'))
  const tree = execFileSync('git', ['-C', store, 'mktree'], { input: `${list.join('\n')}\n`, encoding: 'utf8' }).trim()
  const broken = execFileSync('git', ['-C', store, 'commit-tree', tree, '-p', head, '-m', 'hỏng'], { env, encoding: 'utf8' }).trim()
  sh('git', '-C', store, 'update-ref', 'refs/heads/main', broken)
  await assert.rejects(one.take(), /thiếu dữ liệu/)
  assert.equal(await titleOf(c, p.id), title)
  assert.ok(readdirSync(path.join(one.contentDir, 'data')).length > 30)
  sh('git', '-C', store, 'update-ref', 'refs/heads/main', head)
  assert.ok(good)
  assert.equal(await one.compare(), 'same')
})

test('cổng bị chương trình khác chiếm: app tự dùng cổng khác', async () => {
  const port = one.ports.cms
  await one.stop()
  const other = createServer().listen(port, '127.0.0.1')
  await new Promise((done) => other.once('listening', done))
  one = makeEngine(w, 'may-1')
  await one.start()
  assert.notEqual(one.ports.cms, port)
  c = await client(one)
  await new Promise((done) => other.close(done))
})

test('chỉ máy này vào được, và phải đăng nhập', async () => {
  const lan = sh('sh', '-c', "ifconfig | awk '/inet /{print $2}' | grep -v 127 | head -1 || true")
  if (lan) for (const port of Object.values(one.ports)) await assert.rejects(fetch(`http://${lan}:${port}/`, { signal: AbortSignal.timeout(1500) }))
  assert.equal((await fetch(`${one.origin}/api/pages?draft=true`)).status, 403)
  assert.equal((await fetch(`${one.origin}/api/releases/publish`, { method: 'POST' })).status, 401)
  const login = await fetch(`${one.origin}/api/users/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'app@deedee.local', password: '' }) })
  assert.notEqual(login.status, 200)
})
