// Content kept outside the app: every text, page, draft and picture as plain files in a private Git repository.
// The app loads it on a new machine, saves it while people work, and refuses to overwrite newer work of another machine.
// Accounts, sessions and the list of releases belong to one machine and stay out.
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import pg from 'pg'

import { git, GitError, remoteHead } from './git.mjs'

const LOCAL = /^(users|users_sessions|releases|payload_.*)$/
const FORMAT = 1
const ident = (name) => `"${name.replaceAll('"', '""')}"`

async function connect(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 })
  await client.connect()
  await client.query("set time zone 'UTC'")
  return client
}

async function tablesOf(client) {
  const { rows } = await client.query("select tablename from pg_tables where schemaname = 'public' order by tablename collate \"C\"")
  return rows.map((r) => r.tablename).filter((name) => !LOCAL.test(name))
}
const migrationsOf = async (client) => (await client.query('select name from payload_migrations where batch > 0 order by name')).rows.map((r) => r.name)

/** The same content always gives the same files, so "did anything change?" is a file comparison. */
export async function exportContent(url, dir) {
  const client = await connect(url)
  try {
    // One moment in time, even while somebody saves.
    await client.query('begin isolation level repeatable read read only')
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
    await client.query('commit')
    return counts
  } finally {
    await client.end()
  }
}

/** Replaces the content of the database in one transaction: either all of it or nothing. */
export async function importContent(url, dir) {
  const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'))
  if (manifest.format !== FORMAT) throw new Error('Nội dung này được cất bằng phiên bản ứng dụng khác. Hãy cập nhật ứng dụng.')
  if (!manifest.counts?.pages) throw new Error('Bản nội dung đã cất bị trống.')
  const client = await connect(url)
  try {
    const known = new Set(await migrationsOf(client))
    if (manifest.migrations.some((name) => !known.has(name))) throw new Error('Nội dung này được cất bằng ứng dụng mới hơn. Hãy cập nhật ứng dụng trên máy này.')
    const tables = await tablesOf(client)
    await client.query('begin')
    // Rows arrive table by table; links between them are checked by the counts and by the site build.
    await client.query("set local session_replication_role = 'replica'")
    await client.query(`truncate ${tables.map(ident).join(', ')} cascade`)
    for (const table of tables) {
      const file = path.join(dir, 'data', `${table}.jsonl`)
      const lines = existsSync(file) ? (await readFile(file, 'utf8')).split('\n').filter(Boolean) : []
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
    await client.query('commit')
    return manifest.counts
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    await client.end()
  }
}

/** The folder <dir> holds data/, media/ and manifest.json, and is a Git checkout of the private repository. */
export class ContentStore {
  constructor({ dir, databaseUrl, remote, branch = 'main' }) {
    Object.assign(this, { dir, databaseUrl, remote, branch })
  }

  #git(...args) {
    return git(args, { cwd: this.dir })
  }

  async prepare() {
    await mkdir(path.join(this.dir, 'media'), { recursive: true })
    if (!existsSync(path.join(this.dir, '.git'))) await this.#git('init', '--quiet', `--initial-branch=${this.branch}`)
    // Left behind when the machine went down in the middle of a save.
    await rm(path.join(this.dir, '.git', 'index.lock'), { force: true })
  }

  #marker = () => path.join(this.dir, '.git', 'deedee-loading')

  /** Finishes a load that was cut off. Call after prepare(), before anything reads the database into files. */
  async resume() {
    if (!existsSync(this.#marker())) return false
    const target = (await readFile(this.#marker(), 'utf8')).trim()
    await this.#git('update-ref', `refs/heads/${this.branch}`, target)
    await this.#git('reset', '--hard', '--quiet', target)
    await importContent(this.databaseUrl, this.dir)
    await rm(this.#marker(), { force: true })
    return true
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
      await this.#git('fetch', '--quiet', '--no-tags', ...(first ? ['--depth=1'] : []), this.remote, `+refs/heads/${this.branch}:refs/deedee/remote`)
    }
    return there
  }

  /** Writes the database into the folder and records it as a local commit when something changed. */
  async commit(message) {
    await exportContent(this.databaseUrl, this.dir)
    await this.#git('add', '--all', '--', 'data', 'media', 'manifest.json', '.gitattributes')
    const tree = await this.#git('write-tree')
    const head = await this.head()
    if (head && tree === (await this.#git('rev-parse', `${head}^{tree}`))) return { commit: head, changed: false }
    const commit = await this.#git('commit-tree', tree, ...(head ? ['-p', head] : []), '-m', message)
    await this.#git('update-ref', `refs/heads/${this.branch}`, commit)
    return { commit, changed: true }
  }

  /** Saves everything and sends it. Throws GitError('behind') when another machine has saved something newer. */
  async save(message = 'Cất nội dung') {
    const { commit, changed } = await this.commit(message)
    const there = await this.fetch()
    if (there === commit) return { changed, sent: false }
    if (there && !(await this.#isAncestor(there, commit))) {
      throw new GitError('behind', 'Máy khác đã cất nội dung mới hơn. Vào menu DeeDee Studio → Lấy nội dung mới nhất, rồi sửa tiếp.')
    }
    await this.#git('push', '--quiet', this.remote, `${commit}:refs/heads/${this.branch}`)
    return { changed, sent: true }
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

  /** Loads the newest saved version. What is on this machine is kept on a branch of its own first. */
  async take({ emptyHere = false } = {}) {
    const there = await this.fetch()
    if (!there) throw new Error('Chưa có nội dung nào được cất để lấy về.')
    let kept = null
    if (!emptyHere) {
      const { commit } = await this.commit('Bản của máy này trước khi lấy bản mới')
      if (!(await this.#isAncestor(commit, there))) {
        kept = `may-nay-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
        await this.#git('update-ref', `refs/heads/${kept}`, commit)
      }
    }
    const before = await this.head()
    // Files and database change one after the other: if the machine goes down in between, resume() finishes the job.
    await writeFile(this.#marker(), there)
    await this.#git('update-ref', `refs/heads/${this.branch}`, there)
    await this.#git('reset', '--hard', '--quiet', there)
    try {
      await importContent(this.databaseUrl, this.dir)
    } catch (error) {
      if (before) {
        await this.#git('update-ref', `refs/heads/${this.branch}`, before)
        await this.#git('reset', '--hard', '--quiet', before)
      }
      await rm(this.#marker(), { force: true })
      throw error
    }
    await rm(this.#marker(), { force: true })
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
