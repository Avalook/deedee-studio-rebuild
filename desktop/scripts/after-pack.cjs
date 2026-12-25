// Puts the prepared parts into the finished app; on a Mac it also signs the whole.
const { execFileSync } = require('node:child_process')
const { cpSync, mkdirSync } = require('node:fs')
const path = require('node:path')

const PARTS = ['node', 'postgres', 'git', 'cms', 'builder']
const built = (name) => path.join(__dirname, '..', 'build', name)

exports.default = async function afterPack({ appOutDir, electronPlatformName, packager }) {
  // electron-builder would drop node_modules folders and follow links, so the parts are copied here.
  if (electronPlatformName === 'win32') {
    const parts = path.join(appOutDir, 'resources', 'parts')
    mkdirSync(parts, { recursive: true })
    for (const name of PARTS) cpSync(built(name), path.join(parts, name), { recursive: true })
    return
  }
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`)
  const parts = path.join(app, 'Contents', 'Resources', 'parts')
  mkdirSync(parts, { recursive: true })
  // cp -c shares the disk blocks and keeps the links.
  for (const name of PARTS) execFileSync('cp', ['-Rc', built(name), path.join(parts, name)], { stdio: 'inherit' })
  // Without a paid Apple identity the app gets an ad-hoc signature: Apple chips refuse to run unsigned code.
  // The programs inside keep their own signatures, but for the ones that "lipo" cut down.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
