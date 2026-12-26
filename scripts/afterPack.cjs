const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

// Without a Developer ID electron-builder leaves the app with only the linker's ad-hoc signature and unsealed
// resources; macOS then reports a downloaded copy as damaged instead of an unidentified developer.
module.exports = async function afterPack(context) {
  if (context.electronPlatformName === 'win32') {
    const launcher = path.join(context.appOutDir, 'resources', 'app.asar.unpacked', 'dist-electron', 'windowsJob.exe')
    if (!fs.existsSync(launcher)) throw new Error('Missing windowsJob.exe. Build the Windows installer on Windows x64.')
    const argument = `${context.packager.appInfo.productName} 测试`
    const output = execFileSync(launcher, [process.execPath, '-p', 'process.argv[1]', argument], {
      argv0: 'windowsJob',
      windowsHide: true,
      timeout: 10000,
      encoding: 'utf8',
    })
    if (output.trim() !== argument) throw new Error('Packaged windowsJob.exe failed to pass the argument to Node.')
  }
  if (context.electronPlatformName !== 'darwin' || process.env.CSC_LINK || process.env.CSC_NAME) return
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' })
}
