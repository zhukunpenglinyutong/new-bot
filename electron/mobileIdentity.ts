import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { MobileGrant } from '../shared/mobile'
import { strings } from '../shared/strings'
import { credentialFile } from './credentialFile'

const State = z.strictObject({ version: z.literal(1), key: z.string().min(1), phones: z.array(MobileGrant) })
const file = credentialFile('mobile.bin', State)

export function mobileIdentity(home: string) {
  const sealed = file.open(home)
  let state = sealed.value
  return {
    phones: () => state?.phones ?? [],
    update(phones: z.infer<typeof MobileGrant>[]) {
      if (!state) throw new Error(strings().devices.mobile.unavailable)
      const next = State.parse({ ...state, phones })
      sealed.write(next)
      state = next
    },
    issue(host: string) {
      sealed.ensureWritable()
      if (!net.isIP(host)) throw new Error(strings().devices.mobile.unavailable)
      if (!state) {
        const pair = generateKeyPairSync('ec', {
          namedCurve: 'prime256v1',
        })
        const initial = State.parse({
          version: 1,
          key: pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
          phones: [],
        })
        sealed.write(initial)
        state = initial
      }
      const { key } = state
      const point = createPublicKey(key).export({ format: 'jwk' })
      if (!point.x || !point.y || point.crv !== 'P-256') throw new Error(strings().devices.mobile.unavailable)
      // Security.framework exports a P-256 public key in uncompressed ANSI X9.63 format.
      const pin = createHash('sha256')
        .update(Buffer.from([4]))
        .update(Buffer.from(point.x, 'base64url'))
        .update(Buffer.from(point.y, 'base64url'))
        .digest('base64url')
      return { key, pin, cert: certificateFor(key, host) }
    },
  }
}

function certificateFor(key: string, host: string) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'new-bot-cert-'))
  const config = path.join(directory, 'server.cnf')
  try {
    fs.writeFileSync(
      config,
      [
        '[req]',
        'distinguished_name=dn',
        'prompt=no',
        'x509_extensions=v3',
        '[dn]',
        'CN=Mobile',
        '[v3]',
        'subjectAltName=IP:' + host,
        'basicConstraints=critical,CA:FALSE',
        'keyUsage=critical,digitalSignature',
        'extendedKeyUsage=serverAuth',
        '',
      ].join('\n'),
      { mode: 0o600 },
    )
    return execFileSync(
      '/usr/bin/openssl',
      ['req', '-x509', '-new', '-sha256', '-days', '90', '-config', config, '-key', '/dev/stdin'],
      { input: key, encoding: 'utf8', timeout: 5000, stdio: 'pipe' },
    )
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}
