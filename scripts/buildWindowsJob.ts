import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** Build with the .NET Framework compiler shipped with Windows, before tests or alongside the Electron bundle. */
export function setup() {
  if (process.platform !== 'win32') return
  const compiler = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  )
  const source = path.resolve(process.cwd(), 'harness', 'windowsJob.cs')
  const out = path.resolve(process.cwd(), 'dist-electron', 'windowsJob.exe')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  execFileSync(compiler, ['/nologo', '/platform:x64', `/out:${out}`, source], {
    stdio: 'inherit',
  })
}
