import { MobileAction } from '../shared/mobileSession'
import { createServer } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isLocalAddress } from './lanAddresses'
import { MobilePair, MobileRequest, type MobileFrame } from '../shared/mobile'
import type { z } from 'zod'

interface Options {
  host: string
  port: number
  key: string
  cert: string
  pair: (request: z.infer<typeof MobilePair>, response: ServerResponse) => void
  action: (token: string, action: MobileAction, response: ServerResponse) => void
  authenticated: (token: string, isRemoval: boolean, versions: number[], response: ServerResponse) => void
}

type Failure = Extract<MobileFrame, { kind: 'error' }>['error']
export function rejectMobile(response: ServerResponse, error: Failure) {
  const status = { invalid: 400, expired: 410, denied: 403, revoked: 401, busy: 429, offline: 503, upgrade: 426 }
  response
    .writeHead(status[error], { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ kind: 'error', error }))
}

export function createMobileServer(options: Options) {
  const { host, port, key, cert } = options
  const authority = (host.includes(':') ? '[' + host + ']' : host) + ':' + port
  const server = createServer(
    {
      key,
      cert,
      minVersion: 'TLSv1.2',
      maxHeaderSize: 4096,
      handshakeTimeout: 5000,
      requestTimeout: 10000,
      headersTimeout: 5000,
    },
    (request, response) => {
      response.setHeader('Cache-Control', 'no-store')
      response.setHeader('X-Content-Type-Options', 'nosniff')
      const ip = request.socket.remoteAddress
      if (
        !ip ||
        !isLocalAddress(ip) ||
        request.headers.host !== authority ||
        request.headers.origin !== undefined ||
        request.headers.cookie !== undefined ||
        request.method !== 'POST' ||
        request.headers['content-type'] !== 'application/json'
      ) {
        return rejectMobile(response, 'invalid')
      }
      handle(request, response, options).catch(() => rejectMobile(response, 'invalid'))
    },
  )
  server.maxConnections = 32
  server.maxRequestsPerSocket = 1
  server.setTimeout(15000)
  return server
}

async function handle(request: IncomingMessage, response: ServerResponse, options: Options) {
  const size = Number(request.headers['content-length'])
  if (!Number.isInteger(size) || size < 1 || size > (request.url === '/action' ? 16384 : 2048))
    return rejectMobile(response, 'invalid')
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk)
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (request.url === '/pair') {
    const ask = MobilePair.parse(body)
    if (!ask.versions.includes(1)) return rejectMobile(response, 'upgrade')
    return options.pair(ask, response)
  }
  if (request.url === '/action') {
    const auth = /^Bearer ([\w-]{43})$/.exec(request.headers.authorization ?? '')
    if (!auth) return rejectMobile(response, 'revoked')
    return options.action(auth[1], MobileAction.parse(body), response)
  }
  if (request.url !== '/bots' && request.url !== '/forget') return rejectMobile(response, 'invalid')
  const read = MobileRequest.parse(body)
  const auth = /^Bearer ([\w-]{43})$/.exec(request.headers.authorization ?? '')
  if (!auth) return rejectMobile(response, 'revoked')
  options.authenticated(auth[1], request.url === '/forget', read.versions, response)
}
