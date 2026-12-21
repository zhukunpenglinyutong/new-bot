import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { CodingAgentView } from '../shared/bridge'
import { IS_WINDOWS } from './processTree'
import { isExecutable } from './isExecutable'
import { rereadLoginShellEnv } from './loginShellEnv'
import { codingAgentEnv, isShim, launchOf } from './runCodingAgent'

const VERSION_TIMEOUT_MS = 10_000
const Added = z.object({ added: z.array(z.string()) })

interface Program {
  id: string
  name: string
  binary: string
  isPromptOnStdin?: boolean
}

interface Options<Cli> {
  file: string
  catalog: Cli[]
  initial?: string[]
}

export function createLocalPrograms<Cli extends Program>({ file, catalog, initial }: Options<Cli>) {
  const ProgramId = z.enum(catalog.map(({ id }) => id))
  let added = loadAdded(file, initial)
  let installed: { cli: Cli; path: string }[] = []
  let search = codingAgentEnv().then(findAll)
  search.catch((error: unknown) => console.error('could not look for local programs:', error))

  function findAll(env: NodeJS.ProcessEnv) {
    installed = catalog.flatMap((cli) => {
      const binary = findBinary(cli.binary, env.PATH ?? '')
      // cmd.exe would mangle a prompt given as an argument to a .cmd.
      if (!binary || (isShim(binary) && cli.isPromptOnStdin === false)) return []
      return [{ cli, path: binary }]
    })
    return installed
  }

  async function view(): Promise<CodingAgentView[]> {
    const environment = rereadLoginShellEnv().then(codingAgentEnv)
    search = environment.then(findAll)
    const list = await search
    const env = await environment
    return Promise.all(
      catalog.map(async (cli): Promise<CodingAgentView> => {
        const match = list.find((item) => item.cli.id === cli.id)
        if (!match) return { kind: 'missing', id: cli.id, name: cli.name }
        return {
          kind: 'installed',
          id: cli.id,
          name: cli.name,
          version: await versionOf(match.path, env),
          path: match.path,
          isAdded: added.includes(cli.id),
        }
      }),
    )
  }

  const isAdded = ({ cli }: { cli: Cli }) => added.includes(cli.id)

  return {
    view,
    setAdded(id: unknown, isAdding: unknown) {
      const program = ProgramId.parse(id)
      const rest = added.filter((other) => other !== program)
      const next = z.boolean().parse(isAdding) ? [...rest, program] : rest
      writeAdded(file, next)
      added = next
      return view()
    },
    installed: () => installed.filter(isAdded),
    found: async () => (await search).filter(isAdded),
  }
}

function loadAdded(file: string, initial?: string[]): string[] {
  if (!fs.existsSync(file)) {
    if (initial) writeAdded(file, initial)
    return initial ?? []
  }
  try {
    return Added.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).added
  } catch (error) {
    console.error(`${file} unreadable, no programs enabled:`, error)
    return []
  }
}

function writeAdded(file: string, added: string[]) {
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, `${JSON.stringify({ added }, null, 2)}\n`)
    fs.renameSync(temporary, file)
  } catch (error) {
    fs.rmSync(temporary, { force: true })
    throw error
  }
}

function findBinary(name: string, searchPath: string): string | undefined {
  const extensions = IS_WINDOWS ? ['.exe', '.cmd', '.bat'] : ['']
  for (const dir of searchPath.split(path.delimiter).filter(Boolean))
    for (const extension of extensions) {
      const file = path.join(dir, name + extension)
      if (isExecutable(file)) return file
    }
  return undefined
}

async function versionOf(file: string, env: NodeJS.ProcessEnv): Promise<string> {
  try {
    const launch = launchOf(file, ['--version'])
    const { stdout } = await promisify(execFile)(launch.command, launch.args, {
      timeout: VERSION_TIMEOUT_MS,
      env,
      shell: launch.shell,
      windowsHide: true,
    })
    return stdout.match(/\d+\.\d+[\w.+-]*/)?.[0] ?? ''
  } catch (error) {
    console.error(`could not read the version of ${file}:`, error)
    return ''
  }
}
