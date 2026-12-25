// Collects everything the app carries into desktop/build: Node, Postgres, Git, the admin, and the site builder.
//   node scripts/prepare.mjs            everything
//   node scripts/prepare.mjs builder    only the site builder (also: admin, tools)
// Needs pnpm and the Node version of the project. Run with that Node: it is the one that gets shipped.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, constants, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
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
const WIN = process.platform === 'win32'
if (!['darwin-arm64', 'win32-x64'].includes(`${process.platform}-${process.arch}`)) throw new Error('Mới đóng gói được cho Mac chip Apple và Windows 64-bit.')

const env = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', ASTRO_TELEMETRY_DISABLED: '1' }
if (!WIN) env.PATH = `${path.dirname(process.execPath)}:${process.env.PATH}`
// On Windows pnpm is a script, which only a shell can start. None of the arguments below needs quoting.
const pnpm = (args, options) => run('pnpm', args, { shell: WIN, ...options })
/** Copies, not hard links: nothing in the app may share a file with this machine's package store. */
const install = (cwd, ...args) => pnpm(['install', '--frozen-lockfile', '--prefer-offline', '--config.package-import-method=clone-or-copy', ...args], { cwd, env })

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
  pnpm(['exec', 'next', 'build'], {
    cwd: path.join(work, 'apps/cms'),
    env: { ...env, DD_STANDALONE: '1', NODE_OPTIONS: '--no-deprecation --max-old-space-size=6000', PAYLOAD_SECRET: 'build-only', DATABASE_URL: 'postgres://x:x@127.0.0.1:1/x' },
  })
  const target = path.join(out, 'cms')
  rmSync(target, { recursive: true, force: true })
  // A Windows installer cannot carry links: there each becomes what it points to.
  // (Node's own copy with "dereference" leaves the links further down as they are.)
  if (WIN) copyFollowing(path.join(work, 'apps/cms/.next/standalone'), target)
  else renameSync(path.join(work, 'apps/cms/.next/standalone'), target)
  // Next sees what the picture library asks for, but not the libraries that Windows loads along with it.
  // There can be two versions of it, each with its own folder.
  for (const folder of [...find(target, (entry) => entry.isDirectory() && entry.name === '@img')]) {
    const whole = path.join(work, path.relative(target, folder))
    if (existsSync(whole)) for (const name of readdirSync(whole)) copyFollowing(path.join(whole, name), path.join(folder, name))
  }
  cpSync(path.join(work, 'apps/cms/.next/static'), path.join(target, 'apps/cms/.next/static'), { recursive: true })
  run(process.execPath, ['-e', "require('sharp')"], { cwd: path.join(target, 'apps/cms') })
  if (!existsSync(path.join(target, 'apps/cms/server.js'))) throw new Error('Thiếu server.js của trang quản trị.')
  // Next notes down where it was built. Other people's Macs have no such folder, so the tests must not either.
  for (const name of ['server.js', '.next/required-server-files.json']) {
    const file = path.join(target, 'apps/cms', name)
    // Inside JSON a Windows path has its slashes doubled.
    let text = readFileSync(file, 'utf8')
    for (const dir of [work, repo]) text = text.replaceAll(JSON.stringify(dir).slice(1, -1), '/app').replaceAll(dir.replaceAll('\\', '/'), '/app')
    writeFileSync(file, text)
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
}

/** Everything below `dir` that `pick` says yes to; it does not look further inside those. */
function* find(dir, pick) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (pick(entry)) yield full
    else if (entry.isDirectory()) yield* find(full, pick)
  }
}

/** Copies a folder; links become the files they point to. */
function copyFollowing(from, to) {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const [source, target] = [path.join(from, name), path.join(to, name)]
    if (statSync(source).isDirectory()) copyFollowing(source, target)
    else copyFileSync(source, target)
  }
}

/** pnpm's flat layout brings the packages of the whole workspace. Keeps only what the given parts can reach. */
function prune(root, parts) {
  const needed = new Set()
  const queue = parts.map((part) => path.join(root, part))
  while (queue.length) {
    const dir = realpathSync(queue.pop())
    if (needed.has(dir)) continue
    needed.add(dir)
    const { dependencies, optionalDependencies, peerDependencies, peerDependenciesMeta = {} } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
    const peers = Object.keys(peerDependencies ?? {}).filter((name) => !peerDependenciesMeta[name]?.optional)
    for (const name of [...Object.keys({ ...dependencies, ...optionalDependencies }), ...peers]) {
      for (let at = dir; ; at = path.dirname(at)) {
        const found = path.join(at, 'node_modules', name)
        if (existsSync(path.join(found, 'package.json'))) {
          queue.push(found)
          break
        }
        if (at === root || at === path.dirname(at)) break
      }
    }
  }
  const clean = (modules) => {
    if (!existsSync(modules)) return
    for (const name of readdirSync(modules)) {
      const full = path.join(modules, name)
      if (name.startsWith('@')) {
        clean(full)
        continue
      }
      if (name.startsWith('.')) continue
      if (!existsSync(full) || !needed.has(realpathSync(full))) rmSync(full, { recursive: true, force: true })
      else if (!lstatSync(full).isSymbolicLink()) clean(path.join(full, 'node_modules'))
    }
  }
  for (const part of ['', ...parts]) clean(path.join(root, part, 'node_modules'))
}

function makeBuilder() {
  // Only to try the Windows layout on a Mac.
  const FLAT = WIN || process.env.DD_FLAT === '1'
  const target = realpathSync(out) + path.sep + 'builder'
  sources(target, ['apps/web', 'packages/ui', 'services'])
  rmSync(path.join(target, 'services/forms'), { recursive: true, force: true })
  // The lockfile lists the whole workspace; only these parts and what they need are installed. The flat layout
  // would bring the admin's packages as well, so this one keeps pnpm's own (relative links into node_modules/.pnpm).
  // Not on Windows: its links hold full paths of this machine, and an installer cannot carry them. Flat, only the
  // links between our own parts are left; the app makes those itself, see #installBuilder in src/engine.mjs.
  install(target, '--prod', ...(FLAT ? ['--config.node-linker=hoisted'] : []), '--filter', '@dd/web...', '--filter', '@dd/publisher', '--filter', '@dd/static')
  if (FLAT) {
    prune(target, ['apps/web', 'packages/ui', 'services/publisher', 'services/static'])
    for (const dir of [...find(target, (entry) => entry.isDirectory() && entry.name === '.bin')]) rmSync(dir, { recursive: true, force: true })
    const links = [...find(target, (entry) => entry.isSymbolicLink())].map((link) => [link, realpathSync(link)])
    for (const [link, to] of links) {
      if (path.relative(target, to).startsWith('..')) throw new Error(`Liên kết ra ngoài: ${link} -> ${to}`)
      rmSync(link, { force: true })
    }
    const name = (file) => path.relative(target, file).replaceAll('\\', '/')
    writeFileSync(path.join(target, 'LINKS.json'), JSON.stringify(links.filter(([link]) => !link.includes('.bin')).map(([link, to]) => [name(link), name(to)])))
  }
  rmSync(path.join(target, 'apps/web/fixtures'), { recursive: true, force: true })
  // The package manager's own notes, of use only on this machine.
  for (const name of ['.modules.yaml', '.pnpm-workspace-state-v1.json']) rmSync(path.join(target, 'node_modules', name), { force: true })
  // Command shortcuts with this machine's paths in them; the app starts everything by its real file.
  for (const dir of [...find(target, (entry) => entry.isDirectory() && entry.name === '.bin')]) rmSync(dir, { recursive: true, force: true })
  // More than half of what gets installed is never touched when the finished site is built: test tools, compilers for
  // languages that the site does not use, notes for programmers. Building the same content gives the same files.
  const unused = /^(?:happy-dom|esbuild|@esbuild\/.+|@img\/.+|@tiptap\/.+|sharp|sass|prismjs|undici|@types\/.+|@babel\/(?:types|parser)|csstype|@puckeditor\/cli|@shikijs\/langs)$/
  const packageOf = (dir) => dir.replaceAll('\\', '/').match(/\/node_modules\/((?:@[^/]+\/)?[^/@.][^/]*)$/)?.[1] ?? ''
  const drop = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name)
      if (unused.test(packageOf(full)) || (/\.(?:map|d\.[mc]?ts)$/.test(entry.name) && !full.includes(path.join('astro', 'templates')))) rmSync(full, { recursive: true, force: true })
      else if (entry.isDirectory()) drop(full)
    }
  }
  drop(path.join(target, 'node_modules'))
  for (const dir of ['apps/web', 'packages/ui']) if (existsSync(path.join(target, dir, 'node_modules'))) drop(path.join(target, dir, 'node_modules'))
  for (const link of [...find(target, (entry) => entry.isSymbolicLink())]) if (!existsSync(link)) rmSync(link, { force: true })
  const hash = createHash('sha256').update(read('git', ['rev-parse', 'HEAD'], { cwd: repo })).update(String(Date.now())).digest('hex').slice(0, 10)
  writeFileSync(path.join(target, 'BUILD'), `${JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8')).version}-${hash}\n`)
}

function makeTools() {
  // Node
  rmSync(path.join(out, 'node'), { recursive: true, force: true })
  mkdirSync(path.join(out, 'node/bin'), { recursive: true })
  const node = path.join(out, 'node/bin', WIN ? 'node.exe' : 'node')
  cpSync(process.execPath, node)
  chmodSync(node, 0o755)

  // Git
  const git = path.join(out, 'git')
  rmSync(git, { recursive: true, force: true })
  // Left out: a sign-in window with a whole .NET in it, and the large-file add-on. The app signs in by itself (see
  // services/publisher/git.mjs) and uses neither. That is three quarters of the package.
  const extra = /^(?:git-lfs|git-credential-manager|gcmcore|scalar|createdump|uninstall\.sh|NOTICE$|(?:Atlassian|Avalonia|av_lib|GitHub|GitLab|HarfBuzz|MicroCom|Microsoft|SkiaSharp|System|WindowsBase|mscorlib|netstandard|lib(?:HarfBuzz|Skia|System|Avalonia|clr|coreclr|mscor|host))[\w.-]*\.(?:dll|dylib|so)$|(?:cs|de|es|fr|it|ja|ko|pl|pt-BR|ru|tr|zh-Hans|zh-Hant)$)/i
  const from = path.join(desktop, 'node_modules/dugite/git')
  cpSync(from, git, { recursive: true, verbatimSymlinks: true, filter: (file) => file === from || !extra.test(path.basename(file)) })

  const pg = path.join(out, 'postgres')
  rmSync(pg, { recursive: true, force: true })
  if (WIN) {
    // Left out: other programming languages, and the windows of a tool that is not even there.
    const unused = /^(?:wx.*|.*(?:plperl|plpython|pltcl).*)$/
    cpSync(path.join(desktop, 'node_modules/@embedded-postgres/windows-x64/native'), pg, { recursive: true, filter: (from) => !unused.test(path.basename(from)) })
    // Microsoft's runtime, which Postgres needs and a new Windows does not have. It may be shipped next to a program.
    for (const name of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) cpSync(path.join(process.env.SystemRoot, 'System32', name), path.join(pg, 'bin', name))
    return
  }
  // The npm package holds every library two or three times and for both kinds of Mac.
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
}

mkdirSync(out, { recursive: true })
if (['all', 'tools'].includes(wanted)) makeTools()
if (['all', 'builder'].includes(wanted)) makeBuilder()
if (['all', 'admin'].includes(wanted)) makeAdmin()
const made = { all: ['node', 'postgres', 'git', 'builder', 'cms'], tools: ['node', 'postgres', 'git'], builder: ['builder'], admin: ['cms'] }[wanted]
for (const name of made) {
  let size = 0
  let longest = ''
  for (const file of find(path.join(out, name), (entry) => !entry.isDirectory())) {
    size += lstatSync(file).size
    if (file.length > longest.length) longest = file
  }
  console.log(`${name}: ${Math.round(size / 1024 / 1024)} MB, đường dẫn dài nhất ${longest.length - out.length - 1} chữ`)
}
