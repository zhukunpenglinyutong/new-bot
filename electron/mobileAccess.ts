import type { MobileSession, MobileAction, Permissions } from '../shared/mobileSession'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { z } from 'zod'
import { MobileApproval, MobileFrame, type MobilePair, type MobileView } from '../shared/mobile'
import { strings } from '../shared/strings'
import { mobileIdentity } from './mobileIdentity'
import { createMobileServer, rejectMobile } from './mobileServer'

interface Options {
  home: string
  host: () => string | undefined
  port: number
  bots: () => MobileView['bots']
  recipient: () => { label: string; id: string } | null
  session: MobileSession
  changed: (view: MobileView) => void
}
interface Pending {
  id: string
  phone: string
  code: string
  canChoose: boolean
  canHandoff: boolean
  recipient: ReturnType<Options['recipient']>
  response: ServerResponse
}
const INVITE_MS = 120_000
const REFRESH_MS = 5000
const digest = (token: string) => createHash('sha256').update(token).digest('hex')

export function createMobileAccess({ home, host, port, bots, changed, session, recipient }: Options) {
  let stored: ReturnType<typeof mobileIdentity> | undefined
  const identity = () => (stored ??= mobileIdentity(home))
  const streams = new Map<string, ServerResponse>()
  let server: ReturnType<typeof createMobileServer> | undefined
  let address = ''
  let pin = ''
  let certificate = ''
  let invite: string | null = null
  let attempts = 0
  let deadline = 0
  let expiry: NodeJS.Timeout | undefined
  let pending: Pending | null = null
  function view(): MobileView {
    return {
      isOn: Boolean(server?.listening),
      invitation: invite ? 'NB1 ' + address + ' ' + pin + ' ' + invite : null,
      pending: pending
        ? {
            id: pending.id,
            phone: pending.phone,
            canChoose: pending.canChoose,
            canHandoff: pending.canHandoff,
            recipient: pending.recipient?.label ?? null,
          }
        : null,
      phones: identity()
        .phones()
        .map(({ id, phone, botIds }) => ({ id, phone, botIds, isOnline: streams.has(id) })),
      bots: bots(),
    }
  }
  const emit = () => changed(view())

  function cancel(reason: 'denied' | 'expired' | 'offline' = 'denied') {
    clearTimeout(expiry)
    invite = null
    if (pending) rejectMobile(pending.response, reason)
    pending = null
    deadline = 0
  }
  function issue() {
    if (!server?.listening) throw new Error(strings().devices.mobile.unavailable)
    cancel()
    invite = randomBytes(16).toString('base64url')
    attempts = 0
    deadline = Date.now() + INVITE_MS
    expiry = setTimeout(() => {
      cancel('expired')
      emit()
    }, INVITE_MS)
    emit()
  }
  function pair(request: z.infer<typeof MobilePair>, response: ServerResponse) {
    if (!invite || Date.now() >= deadline) return rejectMobile(response, 'expired')
    if (request.invite !== invite) {
      if (++attempts >= 5) {
        cancel('expired')
        emit()
      }
      return rejectMobile(response, 'expired')
    }
    invite = null
    const id = randomUUID()
    pending = {
      id,
      phone: request.phone,
      code: request.code,
      recipient: recipient(),
      canChoose: request.versions.includes(2),
      canHandoff: request.versions.includes(3),
      response,
    }
    response.setTimeout(INVITE_MS + 1000)
    response.once('close', () => {
      if (pending?.id === id) {
        pending = null
        cancel()
        emit()
      }
    })
    emit()
  }
  function answer(requestId: unknown, value: unknown) {
    if (!pending || pending.id !== z.uuid().parse(requestId)) throw new Error(strings().devices.mobile.expired)
    const { phone, response, code } = pending
    if (Date.now() >= deadline || response.destroyed) {
      cancel('expired')
      emit()
      throw new Error(strings().devices.mobile.expired)
    }
    const approval = MobileApproval.nullable().parse(value)
    const sends = approval?.permissions?.some((item) => item === 'send' || item === 'handoff')
    const destination = sends ? pending.recipient : null
    const current = new Set(bots().map((bot) => bot.id))
    if (
      !approval ||
      (approval.permissions?.length && (!pending.canChoose || approval.botIds.length > 8)) ||
      (approval.permissions?.includes('handoff') && !pending.canHandoff) ||
      (sends && (!destination || destination.id !== recipient()?.id)) ||
      approval.code !== code ||
      !approval.botIds.every((id) => current.has(id))
    ) {
      cancel()
      emit()
      if (approval) throw new Error(strings().devices.mobile.mismatch)
      return
    }
    const token = randomBytes(32).toString('base64url')
    identity().update([
      ...identity().phones(),
      {
        id: randomUUID(),
        phone,
        botIds: approval.botIds,
        ...(approval.permissions?.length ? { permissions: approval.permissions } : {}),
        ...(destination && { recipient: destination.id }),
        digest: digest(token),
      },
    ])
    pending = null
    cancel()
    reply(response, { kind: 'grant', token, protocol: 1, botNames: 1 })
    emit()
  }
  function revoke(value: unknown) {
    const id = z.uuid().parse(value)
    identity().update(
      identity()
        .phones()
        .filter((phone) => phone.id !== id),
    )
    const stream = streams.get(id)
    streams.delete(id)
    stream?.end('data: ' + JSON.stringify({ kind: 'error', error: 'revoked' }) + '\n\n')
    emit()
  }
  function action(token: string, request: MobileAction, response: ServerResponse) {
    const hash = digest(token)
    const phone = identity()
      .phones()
      .find((item) => item.digest === hash)
    if (!phone) return rejectMobile(response, 'revoked')
    const permissions = phone.permissions ?? []
    if (
      !permissions.includes('read') ||
      !allows(permissions, request) ||
      ('text' in request && (!phone.recipient || phone.recipient !== recipient()?.id)) ||
      !phone.botIds.includes(request.botId) ||
      !bots().some((bot) => bot.id === request.botId)
    )
      return rejectMobile(response, 'denied')
    try {
      reply(response, session.act(phone.id, request))
    } catch {
      rejectMobile(response, 'denied')
    }
  }
  function authenticated(token: string, isRemoval: boolean, versions: number[], response: ServerResponse) {
    const hash = digest(token)
    const phone = identity()
      .phones()
      .find((item) => item.digest === hash)
    if (!phone) return rejectMobile(response, 'revoked')
    if (!versions.includes(1)) return rejectMobile(response, 'upgrade')
    if (isRemoval) {
      revoke(phone.id)
      return reply(response, { kind: 'removed' })
    }
    const { id, botIds, recipient: approved } = phone
    const protocol = versions.includes(3) ? 3 : 2
    const permissions = (phone.permissions ?? []).filter((item) => protocol === 3 || item !== 'handoff')
    const modern = versions.includes(2)
    streams.get(id)?.end()
    streams.set(id, response)
    response.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'close' })
    let seq = 0
    let last = ''
    function refresh() {
      if (streams.get(id) !== response || response.destroyed) return
      const visible = bots().filter((bot) => botIds.includes(bot.id))
      const threads = modern && permissions.includes('read') ? visible.map((bot) => session.thread(bot.id)) : []
      const current = approved ? recipient() : null
      const target = current && current.id === approved ? current.label : null
      const text = JSON.stringify([visible, threads, target])
      if (text === last) {
        response.write(': alive\n\n')
        return
      }
      const frame = MobileFrame.safeParse(
        modern
          ? {
              kind: 'session',
              protocol,
              seq,
              grant: id,
              permissions,
              bots: visible,
              threads,
              ...(protocol === 3 && { recipient: target }),
            }
          : { kind: 'bots', seq, protocol: 1, botNames: 1, bots: visible },
      )
      if (!frame.success) {
        response.end()
        return
      }
      last = text
      seq++
      if (!response.write('data: ' + JSON.stringify(frame.data) + '\n\n') && response.writableLength > 1048576)
        response.destroy()
    }
    function publish() {
      try {
        refresh()
      } catch {
        response.destroy()
      }
    }
    const timer = setInterval(publish, modern && permissions.length ? 1500 : REFRESH_MS)
    response.once('close', () => {
      clearInterval(timer)
      if (streams.get(id) === response) {
        streams.delete(id)
        emit()
      }
    })
    publish()
    emit()
  }

  function close() {
    cancel('offline')
    for (const stream of streams.values()) stream.end()
    streams.clear()
    server?.close()
    server?.closeAllConnections()
    server = undefined
  }
  async function setEnabled(value: unknown) {
    if (!z.boolean().parse(value)) {
      close()
      emit()
      return
    }
    if (server) return
    let listener: ReturnType<typeof createMobileServer> | undefined
    try {
      const selected = host()
      if (!selected) throw new Error(strings().devices.mobile.unavailable)
      address = selected
      const credentials = identity().issue(address)
      pin = credentials.pin
      certificate = credentials.cert
      const current = createMobileServer({ host: address, port, ...credentials, pair, authenticated, action })
      listener = current
      server = current
      await new Promise<void>((resolve, reject) => {
        current.once('error', reject)
        current.once('close', resolve)
        current.listen(port, address, () => {
          if (current !== server) current.close()
          resolve()
        })
      })
      if (server === current) emit()
    } catch {
      if (server === listener) close()
      throw new Error(strings().devices.mobile.unavailable)
    }
  }
  return {
    view,
    invite: issue,
    answer,
    revoke,
    close,
    setEnabled,
    certificate: () => certificate,
    cancel: () => {
      cancel()
      emit()
    },
  }
}
function reply(response: ServerResponse, frame: MobileFrame) {
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(frame))
}

function allows(permissions: Permissions, action: MobileAction) {
  switch (action.kind) {
    case 'lookup':
    case 'handoff':
      return permissions.includes('handoff')
    case 'ignore':
      return permissions.includes('decide')
    case 'answer':
      return permissions.includes('decide') && permissions.includes('send')
    case 'send':
    case 'stopReply':
    case 'stopTask':
      return permissions.includes(action.kind)
    default:
      return action satisfies never
  }
}
