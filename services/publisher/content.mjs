// Content kept outside the app: every text, page, draft and picture as plain files in a private Git repository.
// The app loads it on a new machine, saves it while people work, and refuses to overwrite newer work of another machine.
// Accounts, sessions and the list of releases belong to one machine and stay out.
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import pg from 'pg'

import { clearLocks, git, GitError, PID, remoteHead } from './git.mjs'

const LOCAL = /^(users|users_sessions|releases|payload_.*)$/
const FORMAT = 1
/** The version whose pictures are being put into the folder. There only while a load is going on, or was cut off. */
const COMING = 'refs/deedee/coming'
const ident = (name) => `"${name.replaceAll('"', '""')}"`

async function connect(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 })
  // A database that dies between two questions: the next question fails and says so.
  client.on('error', () => {})
  await client.connect()
  await client.query("set time zone 'UTC'")
  return client
}

async function tablesOf(client) {
  const { rows } = await client.query("select tablename from pg_tables where schemaname = 'public' order by tablename collate \"C\"")
  return rows.map((r) => r.tablename).filter((name) => !LOCAL.test(name))
}
const migrationsOf = async (client) => (await client.query('select name from payload_migrations where batch > 0 order by name')).rows.map((r) => r.name)

/**
 * Writes the content into files. The same content always gives the same files, so "did anything change?" is a file
 * comparison. The caller has opened a transaction, so that all tables are from one moment.
 */
async function writeFiles(client, dir) {
  const counts = {}
  const data = path.join(dir, 'data')
  await mkdir(data, { recursive: true })
  for (const table of await tablesOf(client)) {
    const { rows } = await client.query(`select row_to_json(t)::text as line from ${ident(table)} t order by row_to_json(t)::text collate "C"`)
    counts[table] = rows.length
    const file = path.join(data, `${table}.jsonl`)
    if (rows.length) await writeFile(file, rows.map((r) => `${r.line}\n`).join(''))
    else await rm(file, { force: true })
  }
  if (!counts.pages) throw new Error('Nội dung trên máy đang trống nên không cất đè lên bản đã có.')
  for (const name of await readdir(data)) if (!counts[name.replace(/\.jsonl$/, '')]) await rm(path.join(data, name), { force: true })
  await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify({ format: FORMAT, migrations: await migrationsOf(client), counts }, null, 1)}\n`)
  await writeFile(path.join(dir, '.gitattributes'), '* -text\n')
  return counts
}

export async function exportContent(url, dir) {
  const client = await connect(url)
  try {
    await client.query('begin isolation level repeatable read read only')
    const counts = await writeFiles(client, dir)
    await client.query('commit')
    return counts
  } finally {
    await client.end()
  }
}

/** Replaces the content of the database inside the caller's transaction. `read(name)` gives the text of a saved file, or null. */
async function replaceContent(client, read) {
  const manifest = JSON.parse((await read('manifest.json')) ?? '{}')
  if (manifest.format !== FORMAT) throw new Error('Nội dung này được cất bằng phiên bản ứng dụng khác. Hãy cập nhật ứng dụng.')
  if (!manifest.counts?.pages) throw new Error('Bản nội dung đã cất bị trống.')
  const known = new Set(await migrationsOf(client))
  if (manifest.migrations.some((name) => !known.has(name))) throw new Error('Nội dung này được cất bằng ứng dụng mới hơn. Hãy cập nhật ứng dụng trên máy này.')
  const tables = await tablesOf(client)
  // Rows arrive table by table; links between them are checked by the counts and by the site build.
  await client.query("set local session_replication_role = 'replica'")
  await client.query(`truncate ${tables.map(ident).join(', ')} cascade`)
  for (const table of tables) {
    const lines = ((await read(`data/${table}.jsonl`)) ?? '').split('\n').filter(Boolean)
    if (lines.length !== (manifest.counts[table] ?? 0)) throw new Error(`Bản nội dung đã cất bị thiếu dữ liệu (${table}).`)
    if (!lines.length) continue
    const { rows } = await client.query("select column_name from information_schema.columns where table_schema = 'public' and table_name = $1", [table])
    const has = new Set(Object.keys(JSON.parse(lines[0])))
    // A column added by a newer app keeps its default.
    const columns = rows.map((r) => r.column_name).filter((name) => has.has(name)).map(ident).join(', ')
    for (let i = 0; i < lines.length; i += 1000) {
      await client.query(`insert into ${ident(table)} (${columns}) select ${columns} from json_populate_recordset(null::${ident(table)}, $1::json)`, [`[${lines.slice(i, i + 1000).join(',')}]`])
    }
  }
  const { rows: serials } = await client.query(
    `select table_name, column_name, pg_get_serial_sequence(quote_ident(table_name), column_name) as seq
     from information_schema.columns where table_schema = 'public' and table_name = any($1)`,
    [tables],
  )
  for (const { table_name: table, column_name: column, seq } of serials) {
    if (seq) await client.query(`select setval($1, (select coalesce(max(${ident(column)}), 0) + 1 from ${ident(table)}), false)`, [seq])
  }
}

/**
 * Opens a transaction in which nobody else can read or write the content. A save in progress finishes first; one that
 * comes later waits and then works on what this transaction leaves. Asking for all tables at once, or none, cannot
 * end in two sides waiting for each other.
 */
async function beginAlone(client, wait = 30_000) {
  const { rows } = await client.query("select tablename from pg_tables where schemaname = 'public'")
  const tables = rows.map((r) => r.tablename).filter((name) => !/^(users|users_sessions|releases)$/.test(name))
  for (const until = Date.now() + wait; ; ) {
    await client.query('begin')
    try {
      await client.query(`lock table ${tables.map(ident).join(', ')} in access exclusive mode nowait`)
      return
    } catch (error) {
      await client.query('rollback')
      if (error.code !== '55P03') throw error
      if (Date.now() > until) throw new Error('Trang quản trị đang bận lưu. Đợi một chút rồi thử lại.')
      await new Promise((done) => setTimeout(done, 40))
    }
  }
}

/** The folder <dir> holds data/, media/ and manifest.json, and is a Git checkout of the private repository. */
export class ContentStore {
  /** `onProgress(percent)` is told how far a download is. */
  constructor({ dir, databaseUrl, remote, branch = 'main', onProgress }) {
    Object.assign(this, { dir, databaseUrl, remote, branch, onProgress })
  }

  #git(...args) {
    return git(args, { cwd: this.dir })
  }

  async prepare() {
    await mkdir(path.join(this.dir, 'media'), { recursive: true })
    if (!existsSync(path.join(this.dir, '.git'))) await this.#git('init', '--quiet', `--initial-branch=${this.branch}`)
    // Left behind when the machine went down in the middle of a job.
    await clearLocks(path.join(this.dir, '.git'))
  }

  /**
   * After a load the database notes, in the same transaction, which saved version it holds. Until the branch says the
   * same, nothing may be recorded: it would look as if the other machine's work had been removed on purpose.
   * Only the folder and its history move here, never the database: that one is already right.
   * And the other way round: a load that never got into the database gives back the pictures it had brought.
   */
  async settle() {
    const client = await connect(this.databaseUrl)
    try {
      const made = (await client.query("select to_regclass('deedee.loaded') as made")).rows[0].made
      const target = made && (await client.query('select version from deedee.loaded')).rows[0]?.version
      if (!target) {
        await this.#undoPictures()
        return false
      }
      const gone = await this.#pictures('D', await this.head(), target)
      await this.#git('update-ref', `refs/heads/${this.branch}`, target)
      await this.#git('reset', '--mixed', '--quiet', target)
      for (const name of gone) await rm(path.join(this.dir, name), { force: true })
      await this.#git('update-ref', '-d', COMING)
      await client.query('delete from deedee.loaded')
      return true
    } finally {
      await client.end()
    }
  }

  /** Pictures that differ between two versions. `filter`: A added, M replaced, D removed. */
  async #pictures(filter, from, to) {
    if (!from) return []
    return (await this.#git('diff', '--name-only', '--no-renames', `--diff-filter=${filter}`, from, to, '--', 'media')).split('\n').filter(Boolean)
  }

  async #checkout(version, names) {
    // Windows takes at most 32,000 letters in one command.
    for (let i = 0; i < names.length; i += 100) {
      await git(['checkout', '--quiet', version, '--', ...names.slice(i, i + 100)], { cwd: this.dir, pidFile: path.join(this.dir, '.git', PID) })
    }
  }

  /** Pictures come before the rows that mention them, so a load that stops in between leaves pictures of the other machine. */
  async #undoPictures() {
    const coming = await this.#ref(COMING)
    if (!coming) return
    const head = await this.head()
    // On a Mac with nothing on it yet there is nothing to give back; the next try brings the same pictures.
    await this.#checkout(head, await this.#pictures('M', head, coming))
    for (const name of await this.#pictures('A', head, coming)) await rm(path.join(this.dir, name), { force: true })
    await this.#git('update-ref', '-d', COMING)
  }

  #ref = (name) => this.#git('rev-parse', '--verify', '--quiet', name).catch(() => null)
  head = () => this.#ref('HEAD^{commit}')
  #isAncestor = (a, b) => this.#git('merge-base', '--is-ancestor', a, b).then(() => true, () => false)

  /** Every save adds whole files; packed, only their differences take room. Worth it from some 50 MB on. */
  async tidy(limitKb = 50_000) {
    const size = Number(/^size: (\d+)/m.exec(await this.#git('count-objects', '-v'))?.[1] ?? 0)
    if (size < limitKb) return false
    await this.#git('repack', '-d', '--quiet')
    return true
  }

  /** Newest saved version on the other side, fetched. null: nothing saved there yet. */
  async fetch() {
    const there = await remoteHead(this.remote, this.branch)
    if (!there) return null
    if (!(await this.#ref(`${there}^{commit}`))) {
      const first = !(await this.head())
      // The first time this is some 250 MB: hours on a bad line are fine as long as something arrives.
      await git(['fetch', '--progress', '--no-tags', ...(first ? ['--depth=1'] : []), this.remote, `+refs/heads/${this.branch}:refs/deedee/remote`], {
        cwd: this.dir,
        timeout: 6 * 60 * 60 * 1000,
        pidFile: path.join(this.dir, '.git', PID),
        onProgress: this.onProgress,
      })
    }
    return there
  }

  /** Writes the database into the folder and records it as a local commit when something changed. */
  async commit(message) {
    await this.settle()
    await exportContent(this.databaseUrl, this.dir)
    return this.#record(message)
  }

  async #record(message) {
    await this.#git('add', '--all', '--', 'data', 'media', 'manifest.json', '.gitattributes')
    const tree = await this.#git('write-tree')
    const head = await this.head()
    if (head && tree === (await this.#git('rev-parse', `${head}^{tree}`))) return { commit: head, changed: false }
    const commit = await this.#git('commit-tree', tree, ...(head ? ['-p', head] : []), '-m', message)
    await this.#git('update-ref', `refs/heads/${this.branch}`, commit)
    return { commit, changed: true }
  }

  /** Everything as it is now, in one zip file for a drive of one's own. Needs no network. */
  async copyTo(file) {
    const { commit } = await this.commit('Lưu bản sao')
    // Pictures are packed already: squeezing them again takes minutes and gains nothing.
    await git(['archive', '--format=zip', '-0', '-o', file, commit], { cwd: this.dir, timeout: 60 * 60 * 1000 })
  }

  /** Saves everything and sends it. Throws GitError('behind') when another machine has saved something newer. */
  async save(message = 'Cất nội dung') {
    const { commit, changed } = await this.commit(message)
    const there = await this.fetch()
    if (there === commit) return { changed, sent: false }
    if (there && !(await this.#isAncestor(there, commit))) {
      throw new GitError('behind', 'Máy khác đã cất nội dung mới hơn. Vào menu DeeDee Studio → Lấy nội dung mới nhất, rồi sửa tiếp.')
    }
    await this.#push(`${commit}:refs/heads/${this.branch}`)
    await this.#sendKept()
    return { changed, sent: true }
  }

  #push = (what) => git(['push', '--quiet', this.remote, what], { cwd: this.dir, timeout: 6 * 60 * 60 * 1000, pidFile: path.join(this.dir, '.git', PID) })

  /** Versions that were set aside go online too, so that they outlive this machine. Not urgent: tried again next time. */
  async #sendKept() {
    const names = (await this.#git('for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads/may-nay-*')).split('\n').filter(Boolean)
    for (const name of names) {
      if (await this.#ref(`refs/deedee/sent/${name}`)) continue
      try {
        await this.#push(`refs/heads/${name}:refs/heads/${name}`)
        await this.#git('update-ref', `refs/deedee/sent/${name}`, `refs/heads/${name}`)
      } catch {
        return
      }
    }
  }

  /** Is there newer work elsewhere, and is there unsaved work here? Changes nothing in the database. */
  async compare({ emptyHere = false } = {}) {
    const there = await this.fetch()
    if (emptyHere) return there ? 'first' : 'nothing'
    const { commit } = await this.commit('Cất nội dung')
    if (!there) return 'ahead'
    if (there === commit) return 'same'
    if (await this.#isAncestor(there, commit)) return 'ahead'
    if (await this.#isAncestor(commit, there)) return 'behind'
    // Two histories with the same result need no question.
    if ((await this.#git('rev-parse', `${there}^{tree}`)) === (await this.#git('rev-parse', `${commit}^{tree}`))) {
      await this.#git('update-ref', `refs/heads/${this.branch}`, there)
      return 'same'
    }
    return 'conflict'
  }

  /**
   * Loads the newest saved version. What is on this machine is kept on a branch of its own first.
   * The database changes in one step, and that step is the only one that counts. Whenever the work stops, settle()
   * finishes the rest: before that step it takes the new pictures back out, after it, it completes the load.
   */
  async take({ emptyHere = false } = {}) {
    const there = await this.fetch()
    if (!there) throw new Error('Chưa có nội dung nào được cất để lấy về.')
    await this.settle()
    const saved = new Set((await this.#git('ls-tree', '-r', '--name-only', there, '--', 'data', 'manifest.json')).split('\n'))
    const read = async (name) => (saved.has(name) ? this.#git('cat-file', 'blob', `${there}:${name}`) : null)
    let kept = null
    const client = await connect(this.databaseUrl)
    try {
      await client.query('create schema if not exists deedee')
      await client.query('create table if not exists deedee.loaded (version text not null)')
      // From here on nobody can save into content that is about to be replaced.
      await beginAlone(client)
      if (!emptyHere) {
        await writeFiles(client, this.dir)
        const { commit } = await this.#record('Bản của máy này trước khi lấy bản mới')
        if (!(await this.#isAncestor(commit, there))) {
          kept = `may-nay-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
          await this.#git('update-ref', `refs/heads/${kept}`, commit)
        }
      }
      const before = await this.head()
      // Every picture has to be there before a row mentions it.
      await this.#git('update-ref', COMING, there)
      await this.#checkout(there, before ? await this.#pictures('AM', before, there) : ['media'])
      await replaceContent(client, read)
      await client.query('delete from deedee.loaded')
      await client.query('insert into deedee.loaded values ($1)', [there])
      await client.query('commit')
    } catch (error) {
      await client.query('rollback').catch(() => {})
      await this.settle().catch(() => {})
      throw error
    } finally {
      await client.end()
    }
    // The content is in. What follows may fail: the next save starts with settle().
    await this.settle().catch(() => {})
    if (kept) await this.#sendKept()
    return { kept }
  }

  /** Keeps this machine's version as the newest one; the other version stays in the history. */
  async keepMine() {
    const { commit } = await this.commit('Cất nội dung')
    const there = await this.fetch()
    if (there && !(await this.#isAncestor(there, commit))) {
      const tree = await this.#git('rev-parse', `${commit}^{tree}`)
      const merged = await this.#git('commit-tree', tree, '-p', commit, '-p', there, '-m', 'Giữ bản của máy này')
      await this.#git('update-ref', `refs/heads/${this.branch}`, merged)
    }
    return this.save()
  }
}
