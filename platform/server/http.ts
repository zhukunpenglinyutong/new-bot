import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import fs from 'node:fs'
import path from 'node:path'
import type { Context } from 'hono'
import type { Db } from './db/db'
import type { Bus } from './bus'
import { jsonError } from './httputil'
import { admissionRoutes } from './admission'
import { delegationRoutes } from './delegations'
import { directoryRoutes } from './directory'
import { fileRoutes } from './files'
import { flowRoutes } from './flows'
import { usageRoutes } from './usage'
import { sseRoutes } from './sse'
import { consoleRoutes } from './console'

/** 路由与方法白名单的装配点。控制台静态页由同一进程托管。 */

const CONSOLE_DIST = path.resolve(import.meta.dirname, 'console', 'dist')

export function createApp(db: Db, bus: Bus, filesDir: string) {
  const app = new Hono()
  // 请求体上限：JSON 路由 1 MB 足够（委派正文 4 KB 封顶）；附件路径放行到组织上限之上，由路由按设置细查
  // 两个中间件都注册的话会串成链，1 MB 的那道仍会拦下附件，所以这里按路径二选一
  const tooLarge = (message: string) => (c: Context) => c.json({ message }, 413)
  const limitJson = bodyLimit({ maxSize: 1_000_000, onError: tooLarge('请求体太大') })
  const limitFiles = bodyLimit({ maxSize: 250_000_000, onError: tooLarge('文件太大') })
  app.use('*', (c, next) => (c.req.path.startsWith('/v1/files') ? limitFiles : limitJson)(c, next))
  app.onError((error, c) => {
    const { status, message } = jsonError(error)
    return c.json({ message }, contentful(status))
  })
  app.get('/healthz', (c) => c.json({ ok: true }))
  app.route('/', admissionRoutes(db, bus))
  app.route('/', sseRoutes(db, bus))
  app.route('/', delegationRoutes(db, bus))
  app.route('/', directoryRoutes(db, bus))
  app.route('/', fileRoutes(db, filesDir))
  app.route('/', flowRoutes(db, bus))
  app.route('/', usageRoutes(db))
  app.route('/', consoleRoutes(db, bus))
  serveConsole(app)
  return app
}

function serveConsole(app: Hono) {
  if (!fs.existsSync(CONSOLE_DIST)) return
  app.get('/console/*', async (c) => {
    const wanted = c.req.path.replace('/console/', '') || 'index.html'
    const target = path.join(CONSOLE_DIST, wanted.replaceAll('\\', '/'))
    const inside = !path.relative(CONSOLE_DIST, target).startsWith('..')
    const file =
      inside && fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(CONSOLE_DIST, 'index.html')
    const body = await fs.promises.readFile(file)
    return c.body(body, 200, {
      'content-type': contentTypeOf(file),
      // 控制台是一张拿许可说话的页面：默认不往外站递引用，也不许被别人嵌进 iframe
      'content-security-policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    })
  })
  app.get('/console', (c) => c.redirect('/console/'))
  app.get('/', (c) => c.redirect('/console/'))
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
}

const contentTypeOf = (file: string) => CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream'

/** Hono 的状态码参数是字面量联合；HTTP 合法区间内的数字在这里白名单成那个类型。 */
const CONTENTFUL: ContentfulStatusCode[] = [400, 401, 403, 404, 409, 413, 426, 429, 500, 503, 507]
const contentful = (status: number): ContentfulStatusCode => CONTENTFUL.find((code) => code === status) ?? 500

function addressPort(address: string | AddressInfo | null): number {
  if (address && typeof address === 'object') return address.port
  throw new Error('服务端口未知：监听尚未完成')
}

export function listen(app: Hono, port: number): Promise<{ port: () => number; close: () => void }> {
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port }, () =>
      resolve({
        port: () => addressPort(server.address()),
        close: () => server.close(),
      }),
    )
    server.once('error', reject)
  })
}
