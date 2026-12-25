// The activation code is a GitHub token limited to the two repositories. It is kept encrypted by the system's key store.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

export const needsToken = (config) => [config.contentRemote, config.pagesRemote].some((remote) => remote?.startsWith('https://github.com/'))

/** `safeStorage` comes from Electron; the tests bring their own. */
export function tokenStore(dir, safeStorage) {
  const file = path.join(dir, 'activation.bin')
  return {
    async read() {
      const bytes = await readFile(file).catch(() => null)
      if (!bytes) return null
      try {
        return (await safeStorage.decryptStringAsync(bytes)).result
      } catch {
        // Another Mac's file, or a key that is gone: ask for the code again.
        return null
      }
    },
    async write(token) {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Máy không cho cất mã kích hoạt an toàn (kho khoá của máy đang đóng).')
      await mkdir(dir, { recursive: true })
      await writeFile(file, await safeStorage.encryptStringAsync(token), { mode: 0o600 })
    },
    clear: () => rm(file, { force: true }),
  }
}

/** May this code write to both repositories? Resolves with null, or with a sentence for the person who typed it. */
export async function checkToken(token, config, fetcher = fetch) {
  // The older kinds (ghp_, gho_) open everything their owner has, so they are not taken.
  if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(token)) return 'Mã này không đúng dạng. Mã kích hoạt bắt đầu bằng github_pat_ và là một dòng liền.'
  const auth = `Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
  for (const [what, remote] of [['cất nội dung', config.contentRemote], ['đăng website', config.pagesRemote]]) {
    if (!remote?.startsWith('https://github.com/')) continue
    let status
    try {
      // What Git itself asks for before a push: answered with 200 only to someone who may write.
      const res = await fetcher(`${remote}/info/refs?service=git-receive-pack`, { headers: { Authorization: auth, 'User-Agent': 'git/2.56' }, signal: AbortSignal.timeout(20_000), redirect: 'error' })
      status = res.status
      await res.body?.cancel()
    } catch {
      return 'Không kết nối được tới GitHub. Kiểm tra Internet rồi thử lại.'
    }
    if (status === 401) return 'Mã kích hoạt sai hoặc đã hết hạn. Xin mã mới từ người quản lý website.'
    if (status !== 200) return `Mã này chưa được phép ${what}. Nhờ người quản lý website cấp lại mã.`
  }
  return null
}
