// The activation code: what is accepted, what people are told, and that it is never stored in the clear.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { checkToken, needsToken, tokenStore } from '../src/access.mjs'
import { gitEnv } from '../../services/publisher/git.mjs'

const config = { contentRemote: 'https://github.com/a/content.git', pagesRemote: 'https://github.com/a/site.git' }
const token = `github_pat_${'x'.repeat(40)}`
const answers = (...list) => {
  const asked = []
  const fetcher = async (url, options) => {
    asked.push([url, options])
    const next = list.shift()
    if (next instanceof Error) throw next
    return new Response('', { status: next })
  }
  return { asked, fetcher }
}

test('chỉ hỏi mã khi có dùng GitHub', () => {
  assert.equal(needsToken(config), true)
  assert.equal(needsToken({ contentRemote: 'file:///x', pagesRemote: 'file:///y' }), false)
})

test('mã đúng: hỏi quyền ghi của cả hai kho, không để mã trong địa chỉ', async () => {
  const { asked, fetcher } = answers(200, 200)
  assert.equal(await checkToken(token, config, fetcher), null)
  assert.equal(asked.length, 2)
  for (const [url, options] of asked) {
    assert.ok(url.endsWith('service=git-receive-pack'))
    assert.ok(!url.includes(token))
    assert.equal(options.redirect, 'error')
  }
})

test('mã sai, thiếu quyền, mất mạng: mỗi trường hợp một câu riêng', async () => {
  assert.match(await checkToken('abc', config, answers().fetcher), /không đúng dạng/)
  assert.match(await checkToken(token, config, answers(401).fetcher), /sai hoặc đã hết hạn/)
  assert.match(await checkToken(token, config, answers(403).fetcher), /cất nội dung/)
  assert.match(await checkToken(token, config, answers(200, 404).fetcher), /đăng website/)
  assert.match(await checkToken(token, config, answers(new Error('x')).fetcher), /Internet/)
})

test('cất mã: đã mã hoá, chỉ chủ máy đọc được; tệp hỏng thì hỏi lại', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dd-access-'))
  const lock = (text) => Buffer.from([...Buffer.from(text)].map((b) => b ^ 90))
  const safe = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text) => lock(text),
    decryptStringAsync: async (bytes) => {
      const result = lock(bytes).toString()
      if (!result.startsWith('github_pat_')) throw new Error('bad')
      return { result }
    },
  }
  const store = tokenStore(dir, safe)
  assert.equal(await store.read(), null)
  await store.write(token)
  assert.equal(await store.read(), token)
  const file = path.join(dir, 'activation.bin')
  // Windows keeps other people out by the folder, not by the file.
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.ok(!readFileSync(file, 'latin1').includes('github_pat_'))
  await store.clear()
  assert.equal(await store.read(), null)
  await assert.rejects(tokenStore(dir, { ...safe, isAsyncEncryptionAvailable: async () => false }).write(token), /kho khoá/)
  rmSync(dir, { recursive: true })
})

test('Git nhận mã qua tiêu đề, không qua dòng lệnh, và chỉ cho github.com', () => {
  const env = gitEnv({ DD_GIT_TOKEN: token, PATH: '/usr/bin' })
  assert.equal(env.DD_GIT_TOKEN, undefined)
  const at = Object.keys(env).find((k) => env[k] === 'http.https://github.com/.extraheader')
  assert.ok(at)
  assert.ok(!Object.values(env).some((v) => v.includes(token)))
})
