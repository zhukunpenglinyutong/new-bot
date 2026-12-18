import fs from 'node:fs'
import { createBus } from './bus'
import type { Db } from './db/db'
import { createDb } from './db/db'
import { readEnv } from './env'
import { createApp, listen } from './http'
import { startJobs } from './jobs'
import { createOrg, createUser, issueLicense, theOrg } from './store/users'
import { newId } from '../../shared/newId'

/** 平台服务入口：迁移 → 首启生成组织与管理员许可 → 监听。 */

const env = readEnv()

/** 部署输出走 stdout 一条路：首启许可、监听地址都从这里出去。 */
const log = (message: string) => process.stdout.write(`${message}\n`)

const store = createDb(env.databaseUrl)
await store.migrate()
const db = store.db
const bus = createBus(db)
const app = createApp(db, bus, env.filesDir)
fs.mkdirSync(env.filesDir, { recursive: true })
const stopJobs = startJobs(db, bus)

const org = await theOrg(db)
if (!org) {
  const created = await createOrg(db, newId('o'), env.orgName)
  const admin = await bootstrapAdmin(db, created.id, env.adminLicenseFile)
  log(`平台已初始化：组织「${created.name}」`)
  log(`管理员用户：${admin.name}（${admin.userId}）`)
  log(`管理员许可（登录控制台用）：\n  ${admin.token}`)
  log(`已写入 ${env.adminLicenseFile}；登录后可删除该文件。`)
} else {
  log(`平台启动：组织「${org.name}」`)
}

const server = await listen(app, env.port)
log(`监听 ${server.port()}（/console 控制台，/v1 API，/healthz 探活）`)

async function bootstrapAdmin(db: Db, orgId: string, licenseFile: string) {
  const admin = await createUser(db, { id: newId('u'), orgId, name: '管理员', role: 'admin' })
  const issued = await issueLicense(db, admin.id, '部署首启')
  fs.writeFileSync(licenseFile, `${issued.token}\n`, { mode: 0o600 })
  return { token: issued.token, userId: admin.id, name: admin.name }
}

const shutdown = () => {
  stopJobs()
  server.close()
  void store.close().then(() => process.exit(0))
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
