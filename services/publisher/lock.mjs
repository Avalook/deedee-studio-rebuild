// One publish, rollback or save at a time, also across processes. A lock whose owner is gone does not count.
import { mkdir, open, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'

const file = (dir) => path.join(dir, 'publish.lock')

/** `wait`: how long to stand in line, in milliseconds. The app saves in the background, and a publish waits for that. */
export async function lock(dir, wait = 0) {
  await mkdir(dir, { recursive: true })
  const until = Date.now() + wait
  for (let attempt = 0; attempt < 2; ) {
    try {
      const handle = await open(file(dir), 'wx')
      await handle.writeFile(String(process.pid))
      await handle.close()
      return
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const pid = Number(await readFile(file(dir), 'utf8').catch(() => 0))
      let alive = false
      try {
        if (pid > 0) alive = process.kill(pid, 0)
      } catch {
        alive = false
      }
      if (alive) {
        if (Date.now() >= until) throw Object.assign(new Error('Đang đăng hoặc cất nội dung. Đợi xong rồi thử lại.'), { code: 'LOCKED' })
        await new Promise((done) => setTimeout(done, 200))
        continue
      }
      attempt++
      await unlink(file(dir)).catch(() => {})
    }
  }
  throw new Error('Không lấy được khoá đăng bài.')
}

export const unlock = (dir) => unlink(file(dir)).catch(() => {})
