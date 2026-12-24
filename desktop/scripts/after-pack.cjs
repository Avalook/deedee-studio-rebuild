// Puts the prepared parts into the finished app and signs the whole.
const { execFileSync } = require('node:child_process')
const path = require('node:path')

exports.default = async function afterPack({ appOutDir, packager }) {
  const app = path.join(appOutDir, `${packager.appInfo.productFilename}.app`)
  const parts = path.join(app, 'Contents', 'Resources', 'parts')
  execFileSync('mkdir', ['-p', parts])
  // electron-builder would drop node_modules folders and follow links; cp -c shares the disk blocks and keeps the links.
  for (const name of ['node', 'postgres', 'git', 'cms', 'builder']) execFileSync('cp', ['-Rc', path.join(__dirname, '..', 'build', name), path.join(parts, name)], { stdio: 'inherit' })
  // Without a paid Apple identity the app gets an ad-hoc signature: Apple chips refuse to run unsigned code.
  // The programs inside keep their own signatures, but for the ones that "lipo" cut down.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
