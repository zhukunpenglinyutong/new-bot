import fs from 'node:fs'
import path from 'node:path'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import * as schema from './schema'

/** 平台唯一的存储路径：一个 PostgreSQL。启动时自动跑迁移。 */

export function createDb(databaseUrl: string, migrationsFolder?: string) {
  const pg = postgres(databaseUrl, { max: 20 })
  const db = drizzle(pg, { schema })
  return {
    pg,
    db,
    migrate: (folder = migrationsFolder ?? defaultMigrationsFolder()) => migrate(db, { migrationsFolder: folder }),
    close: () => pg.end(),
  }
}

export type Db = ReturnType<typeof createDb>['db']

/** The migrations ride along the build; the bundle may live anywhere, so resolve from here. */
function defaultMigrationsFolder(): string {
  const here = path.join(path.dirname(fileUrlToPath(import.meta.url)), 'migrations')
  if (fs.existsSync(here)) return here
  // running from source (tests): the folder sits next to this file
  return path.resolve(import.meta.dirname, 'migrations')
}

function fileUrlToPath(url: string): string {
  return url.startsWith('file:') ? new URL(url).pathname.replace(/^\/([A-Za-z]:)/, '$1') : url
}
