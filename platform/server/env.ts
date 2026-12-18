import fs from 'node:fs'
import path from 'node:path'

/** 平台服务的配置：全部来自环境变量，docker compose 里给，本地开发给默认值。 */

interface Env {
  port: number
  databaseUrl: string
  filesDir: string // the attachments volume
  orgName: string
  adminLicenseFile: string // where the first-boot admin license is written
}

export function readEnv(): Env {
  const dataDir = process.env.PLATFORM_DATA_DIR ?? path.resolve('platform-data')
  fs.mkdirSync(dataDir, { recursive: true })
  const port = Number(process.env.PLATFORM_PORT ?? 8787)
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error(`PLATFORM_PORT 不是合法端口：${process.env.PLATFORM_PORT}`)
  return {
    port,
    databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:newbot@localhost:5433/new_bot_platform',
    filesDir: process.env.PLATFORM_FILES_DIR ?? path.join(dataDir, 'files'),
    orgName: process.env.PLATFORM_ORG_NAME ?? 'New Bot 组织',
    adminLicenseFile: path.join(dataDir, 'admin-license.txt'),
  }
}
