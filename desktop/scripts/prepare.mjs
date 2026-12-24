// Collects everything the app carries into desktop/build: Node, Postgres, Git, the admin, and the site builder.
//   node scripts/prepare.mjs            everything
//   node scripts/prepare.mjs builder    only the site builder (also: admin, tools)
// Needs pnpm and the Node version of the project. Run with that Node: it is the one that gets shipped.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, constants, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repo = path.resolve(desktop, '..')
const out = path.join(desktop, 'build')
const wanted = process.argv[2] ?? 'all'
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options })
const read = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', ...options }).trim()

const version = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8')).devDependencies.node
if (process.version !== `v${version}`) throw new Error(`Chạy bằng Node ${version} (đang là ${process.version}).`)
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Mới đóng gói được cho Mac chip Apple.')

const env = { ...process.env, PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' }
/** Copies, not hard links: nothing in the app may share a file with this machine's package store. */
const install = (cwd, ...args) => run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--config.package-import-method=clone-or-copy', ...args], { cwd, env })

/** Copies the project's own files (tracked or new, never ignored ones) for the given folders. */
function sources(target, folders) {
  rmSync(target, { recursive: true, force: true })
  const files = read('git', ['ls-files', '-co', '--exclude-standard', '-z', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', ...folders], { cwd: repo, maxBuffer: 1 << 26 }).split('\0').filter(Boolean)
  for (const file of files) {
    if (existsSync(path.join(repo, file))) cpSync(path.join(repo, file), path.join(target, file), { mode: constants.COPYFILE_FICLONE })
  }
}

function makeAdmin() {
  const work = path.join(out, 'work-admin')
  sources(work, ['apps', 'packages', 'services'])
  // One flat node_modules, so that Next can copy out the files it needs without links.
  install(work, '--config.node-linker=hoisted')
  run('pnpm', ['exec', 'next', 'build'], {
    cwd: path.join(work, 'apps/cms'),
    env: { ...env, DD_STANDALONE: '1', NODE_OPTIONS: '--no-deprecation --max-old-space-size=6000', PAYLOAD_SECRET: 'build-only', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x' },
  })
  const target = path.join(out, 'cms')
  rmSync(target, { recursive: true, force: true })
  renameSync(path.join(work, 'apps/cms/.next/standalone'), target)
  cpSync(path.join(work, 'apps/cms/.next/static'), path.join(target, 'apps/cms/.next/static'), { recursive: true })
  if (!existsSync(path.join(target, 'apps/cms/server.js'))) throw new Error('Thiếu server.js của trang quản trị.')
  // Next notes down where it was built. Other people's Macs have no such folder, so the tests must not either.
  for (const name of ['server.js', '.next/required-server-files.json']) {
    const file = path.join(target, 'apps/cms', name)
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(work, '/app').replaceAll(repo, '/app'))
  }
  rmSync(work, { recursive: true, force: true })
}

function makeBuilder() {
  const target = path.join(out, 'builder')
  sources(target, ['apps/web', 'packages/ui', 'services'])
  rmSync(path.join(target, 'services/forms'), { recursive: true, force: true })
  // The lockfile lists the whole workspace; only these parts and what they need are installed. The flat layout
  // would bring the admin's packages as well, so this one keeps pnpm's own (relative links into node_modules/.pnpm).
  install(target, '--prod', '--filter', '@dd/web...', '--filter', '@dd/publisher', '--filter', '@dd/static')
  rmSync(path.join(target, 'apps/web/fixtures'), { recursive: true, force: true })
  // The package manager's own notes, of use only on this machine.
  for (const name of ['.modules.yaml', '.pnpm-workspace-state-v1.json']) rmSync(path.join(target, 'node_modules', name), { force: true })
  // Command shortcuts with this machine's paths in them; the app starts everything by its real file.
  run('find', [target, '-type', 'd', '-name', '.bin', '-prune', '-exec', 'rm', '-rf', '{}', '+'])
  const hash = createHash('sha256').update(read('git', ['rev-parse', 'HEAD'], { cwd: repo })).update(String(Date.now())).digest('hex').slice(0, 10)
  writeFileSync(path.join(target, 'BUILD'), `${JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8')).version}-${hash}\n`)
}

function makeTools() {
  // Node
  rmSync(path.join(out, 'node'), { recursive: true, force: true })
  mkdirSync(path.join(out, 'node/bin'), { recursive: true })
  cpSync(process.execPath, path.join(out, 'node/bin/node'))
  chmodSync(path.join(out, 'node/bin/node'), 0o755)

  // Postgres: the npm package holds every library two or three times and for both kinds of Mac.
  const pg = path.join(out, 'postgres')
  rmSync(pg, { recursive: true, force: true })
  cpSync(path.join(desktop, 'node_modules/@embedded-postgres/darwin-arm64/native'), pg, { recursive: true, verbatimSymlinks: true })
  for (const name of readdirSync(path.join(pg, 'lib/postgresql'))) {
    if (/plperl|plpython|pltcl|debugger|pgxs/.test(name)) rmSync(path.join(pg, 'lib/postgresql', name), { recursive: true, force: true })
  }
  for (const folder of ['bin', 'lib', 'lib/postgresql']) {
    const seen = new Map()
    for (const name of readdirSync(path.join(pg, folder)).sort((a, b) => b.length - a.length)) {
      const file = path.join(pg, folder, name)
      if (!lstatSync(file).isFile()) continue
      const hash = createHash('sha1').update(readFileSync(file)).digest('hex')
      if (seen.has(hash)) {
        rmSync(file)
        symlinkSync(seen.get(hash), file)
        continue
      }
      seen.set(hash, name)
      if (read('lipo', ['-archs', file]).split(' ').length > 1) run('lipo', [file, '-thin', 'arm64', '-output', file])
    }
  }

  // Git
  const git = path.join(out, 'git')
  rmSync(git, { recursive: true, force: true })
  cpSync(path.join(desktop, 'node_modules/dugite/git'), git, { recursive: true, verbatimSymlinks: true })
}

mkdirSync(out, { recursive: true })
if (['all', 'tools'].includes(wanted)) makeTools()
if (['all', 'builder'].includes(wanted)) makeBuilder()
if (['all', 'admin'].includes(wanted)) makeAdmin()
const made = { all: ['node', 'postgres', 'git', 'builder', 'cms'], tools: ['node', 'postgres', 'git'], builder: ['builder'], admin: ['cms'] }[wanted]
run('du', ['-sh', ...made.map((name) => path.join(out, name))])
