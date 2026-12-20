import { randomBytes } from 'node:crypto'
import http from 'node:http'
import { auth, type OAuthClientProvider } from '@ai-sdk/mcp'
import { z } from 'zod'
import { APP_NAME } from '../shared/appIdentity'
import { strings } from '../shared/strings'

const LOGIN_TIMEOUT_MS = 5 * 60_000
const CALLBACK_PATH = '/callback'

const Tokens = z.looseObject({
  access_token: z.string(),
  token_type: z.string(),
  expires_in: z.number().optional(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
})
const Client = z.looseObject({ client_id: z.string(), client_secret: z.string().optional() })
const Login = z.object({
  redirectUrl: z.string().optional(), // the one the client was registered with
  client: Client.optional(),
  tokens: Tokens.optional(),
  verifier: z.string().optional(),
})
/** The logins to remote MCP servers, by server URL. */
export const McpLogins = z.record(z.string(), Login)
export type McpLogins = z.infer<typeof McpLogins>

/** Where the logins are kept: the system keychain, so no token sits in a plain file. */
export interface McpLoginStore {
  read: () => McpLogins
  write: (logins: McpLogins) => void
}

interface Browser {
  redirectUrl: string
  open: (url: string) => void
}

/** Logging in to remote MCP servers with OAuth: in the browser when the user asks, with the saved tokens otherwise. */
export function createMcpAuth({ store, openUrl }: { store: McpLoginStore; openUrl: (url: string) => void }) {
  let cancel: (() => void) | null = null
  return {
    /** The saved login to connect to `url` with; without one, a server that wants a login says so instead. */
    savedProvider: (url: string): OAuthClientProvider | undefined =>
      store.read()[url]?.tokens ? providerOf(url, store, null) : undefined,
    /** Opens the server's login page in the browser and waits for the user to come back from it. */
    async login(url: string): Promise<void> {
      cancel?.()
      const { tokens: _stale, ...rest } = store.read()[url] ?? {}
      store.write({ ...store.read(), [url]: rest })
      const callback = await listenForCallback()
      cancel = callback.cancel
      try {
        const provider = providerOf(url, store, { redirectUrl: callback.url, open: openUrl })
        if ((await auth(provider, { serverUrl: url })) === 'AUTHORIZED') return
        const { code, state } = await callback.result
        await auth(provider, { serverUrl: url, authorizationCode: code, callbackState: state })
      } finally {
        callback.close()
        if (cancel === callback.cancel) cancel = null
      }
    },
    cancelLogin: () => cancel?.(),
    forget: (url: string) => {
      const { [url]: gone, ...rest } = store.read()
      if (gone) store.write(rest)
    },
  }
}

export type McpAuth = ReturnType<typeof createMcpAuth>

function providerOf(url: string, store: McpLoginStore, browser: Browser | null): OAuthClientProvider {
  const saved = () => store.read()[url] ?? {}
  const save = (patch: Partial<z.infer<typeof Login>>) =>
    store.write({ ...store.read(), [url]: { ...saved(), ...patch } })
  const redirectUrl = () => browser?.redirectUrl ?? saved().redirectUrl ?? `http://127.0.0.1${CALLBACK_PATH}`
  let state: string | undefined
  return {
    get redirectUrl() {
      return redirectUrl()
    },
    get clientMetadata() {
      return {
        client_name: APP_NAME,
        redirect_uris: [redirectUrl()],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }
    },
    // a client registered for another port cannot come back to this one: register again
    clientInformation: () => (saved().redirectUrl === redirectUrl() ? saved().client : undefined),
    saveClientInformation: (client) => save({ client: Client.parse(client), redirectUrl: redirectUrl() }),
    isClientInformationDynamicallyRegistered: () => true,
    tokens: () => saved().tokens,
    saveTokens: (tokens) => save({ tokens: Tokens.parse(tokens) }),
    saveCodeVerifier: (verifier) => save({ verifier }),
    codeVerifier: () => {
      const { verifier } = saved()
      if (!verifier) throw new Error(strings().harness.mcp.loginLost)
      return verifier
    },
    // without a browser to open, the server is left showing that it wants a login
    redirectToAuthorization: (authorizationUrl) => {
      // the server names this page: anything but a web page could start another app on this computer
      if (!['https:', 'http:'].includes(authorizationUrl.protocol)) throw new Error(strings().harness.mcp.badLoginPage)
      browser?.open(authorizationUrl.href)
    },
    invalidateCredentials: (scope) => {
      if (scope === 'all') return save({ client: undefined, tokens: undefined, verifier: undefined })
      if (scope === 'client') return save({ client: undefined })
      if (scope === 'tokens') return save({ tokens: undefined })
      return save({ verifier: undefined })
    },
    state: () => randomBytes(16).toString('hex'),
    saveState: (next) => {
      state = next
    },
    storedState: () => state,
  }
}

interface Callback {
  url: string
  result: Promise<{ code: string; state: string | undefined }>
  cancel: () => void
  close: () => void
}

/** A page on this computer the browser comes back to after the login, with the code to finish it. */
async function listenForCallback(): Promise<Callback> {
  let settle: { resolve: (value: { code: string; state: string | undefined }) => void; reject: (error: Error) => void }
  const result = new Promise<{ code: string; state: string | undefined }>((resolve, reject) => {
    settle = { resolve, reject }
  })
  result.catch(() => {}) // a login nobody waits for any more must not crash the app
  const server = http.createServer((request, response) => {
    const { pathname, searchParams: query } = new URL(request.url ?? '/', 'http://127.0.0.1')
    if (pathname !== CALLBACK_PATH) {
      response.writeHead(404).end()
      return
    }
    const code = query.get('code')
    const words = strings().harness.mcp
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(
      `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title><p>${code ? words.loginDone : words.loginFailedPage}</p>`,
    )
    if (code) settle.resolve({ code, state: query.get('state') ?? undefined })
    else settle.reject(new Error(words.loginRefused(query.get('error_description') ?? query.get('error') ?? '')))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const timer = setTimeout(() => settle.reject(new Error(strings().harness.mcp.loginTimedOut)), LOGIN_TIMEOUT_MS)
  return {
    url: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
    result,
    cancel: () => settle.reject(new Error(strings().harness.mcp.loginCancelled)),
    close: () => {
      clearTimeout(timer)
      server.close()
    },
  }
}
