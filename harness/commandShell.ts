import path from 'node:path'
import { isExecutable } from './isExecutable'
import { IS_WINDOWS } from './processTree'

const shellArgs = (command: string) => ['-c', command]

export const cmdArgs = (command: string) => ['/d', '/s', '/c', `"${command}"`]

/** Resolve once per tool set so a changed installation cannot switch syntax between the prompt and execution. */
export function commandShell() {
  if (!IS_WINDOWS) return { description: '/bin/sh', file: '/bin/sh', args: shellArgs }
  const bash = gitBash()
  if (bash) return { description: 'Git Bash，使用 Bash 语法，路径用 /，有空格时加引号', file: bash, args: shellArgs }
  return { description: 'Windows 的 cmd.exe，使用 cmd 语法', file: windowsCmd(), args: cmdArgs }
}

export function windowsCmd() {
  return path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
}

function gitBash() {
  const { ProgramFiles, LOCALAPPDATA, PATH } = process.env
  const system = [ProgramFiles, process.env['ProgramFiles(x86)'], LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs')]
  for (const folder of system) {
    if (!folder || !path.isAbsolute(folder)) continue
    const bash = path.join(folder, 'Git', 'bin', 'bash.exe')
    if (isExecutable(bash)) return bash
  }
  // Custom and portable Git installs put cmd or bin on PATH. A standalone bash.exe could be WSL.
  for (const entry of PATH?.split(';') ?? []) {
    const folder = path.normalize(entry.replace(/^"(.*)"$/, '$1'))
    if (!path.isAbsolute(folder) || !/^(cmd|bin)$/i.test(path.basename(folder))) continue
    if (!isExecutable(path.join(folder, 'git.exe'))) continue
    const bash = path.join(path.dirname(folder), 'bin', 'bash.exe')
    if (isExecutable(bash)) return bash
  }
  return undefined
}
