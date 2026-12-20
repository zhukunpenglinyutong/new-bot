import crypto from 'node:crypto'
import fs from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import zlib from 'node:zlib'
import { z } from 'zod'
import { strings } from '../shared/strings'

/** How a place stores what a backup gives it: compressed on this computer, also sealed for the cloud. */
export interface BackupCodec {
  blobName: (hash: string) => string // the name a file with this content is stored under
  encode: (from: fs.ReadStream, to: string) => Promise<void>
  decode: (from: string, to: string) => Promise<void> // throws a readable reason when `from` was not encoded this way
  seal: (data: Buffer) => Promise<Buffer> // for the small things: a day's list of files
  open: (data: Buffer) => Promise<Buffer>
}

const gzip = promisify(zlib.gzip)
const gunzip = promisify(zlib.gunzip)

/** For the backups on this computer: compressed, named by their content's hash. */
export const PLAIN_CODEC: BackupCodec = {
  blobName: (hash) => hash,
  encode: (from, to) => pipeline(from, zlib.createGzip(), fs.createWriteStream(to)),
  decode: (from, to) =>
    pipeline(fs.createReadStream(from), zlib.createGunzip(), fs.createWriteStream(to)).catch((error) => {
      throw unreadable(error)
    }),
  seal: (data) => gzip(data),
  open: (data) => gunzip(data).catch((error) => Promise.reject(unreadable(error))),
}

const MAGIC = Buffer.from('NYB1')
const IV_BYTES = 12
const TAG_BYTES = 16
const HEAD_BYTES = MAGIC.length + IV_BYTES

/**
 * For the cloud: compressed, then sealed with AES-256-GCM under a key made from `dataKey`, and named by a keyed hash so
 * the names say nothing about the content either. Layout: MAGIC, IV, ciphertext, tag.
 */
export function sealedCodec(dataKey: Buffer): BackupCodec {
  const blobKey = derive(dataKey, 'blobs')
  const nameKey = derive(dataKey, 'names')
  return {
    blobName: (hash) => crypto.createHmac('sha256', nameKey).update(hash).digest('hex'),
    async encode(from, to) {
      const iv = crypto.randomBytes(IV_BYTES)
      const cipher = crypto.createCipheriv('aes-256-gcm', blobKey, iv)
      await pipeline(
        from,
        zlib.createGzip(),
        cipher,
        async function* (sealed) {
          yield Buffer.concat([MAGIC, iv])
          for await (const chunk of sealed) yield chunk
          yield cipher.getAuthTag()
        },
        fs.createWriteStream(to),
      )
    },
    async decode(from, to) {
      const { size } = await fs.promises.stat(from)
      if (size < HEAD_BYTES + TAG_BYTES) throw unreadable()
      const head = Buffer.alloc(HEAD_BYTES)
      const tag = Buffer.alloc(TAG_BYTES)
      const handle = await fs.promises.open(from)
      try {
        await handle.read(head, 0, HEAD_BYTES, 0)
        await handle.read(tag, 0, TAG_BYTES, size - TAG_BYTES)
      } finally {
        await handle.close()
      }
      if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw unreadable()
      const decipher = crypto.createDecipheriv('aes-256-gcm', blobKey, head.subarray(MAGIC.length))
      decipher.setAuthTag(tag)
      await pipeline(
        fs.createReadStream(from, { start: HEAD_BYTES, end: size - TAG_BYTES - 1 }),
        decipher,
        zlib.createGunzip(),
        fs.createWriteStream(to),
      ).catch((error) => {
        throw unreadable(error)
      })
    },
    async seal(data) {
      const iv = crypto.randomBytes(IV_BYTES)
      const cipher = crypto.createCipheriv('aes-256-gcm', blobKey, iv)
      const sealed = Buffer.concat([cipher.update(await gzip(data)), cipher.final()])
      return Buffer.concat([MAGIC, iv, sealed, cipher.getAuthTag()])
    },
    async open(data) {
      if (data.length < HEAD_BYTES + TAG_BYTES || !data.subarray(0, MAGIC.length).equals(MAGIC)) throw unreadable()
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', blobKey, data.subarray(MAGIC.length, HEAD_BYTES))
        decipher.setAuthTag(data.subarray(data.length - TAG_BYTES))
        const zipped = Buffer.concat([
          decipher.update(data.subarray(HEAD_BYTES, data.length - TAG_BYTES)),
          decipher.final(),
        ])
        return await gunzip(zipped)
      } catch (error) {
        throw unreadable(error)
      }
    },
  }
}

const derive = (dataKey: Buffer, purpose: string) =>
  Buffer.from(crypto.hkdfSync('sha256', dataKey, Buffer.alloc(0), `nengyongbot-backup-${purpose}`, 32))

const unreadable = (cause?: unknown) => new Error(strings().backup.errors.unreadable, { cause })

const KEY_BYTES = 32
const SALT_BYTES = 16
// N 2^15, r 8: 32 MiB per guess, a fraction of a second here; Node's default maxmem is exactly that and rejects it
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const scrypt = promisify<crypto.BinaryLike, crypto.BinaryLike, number, crypto.ScryptOptions, Buffer>(crypto.scrypt)

const Base64 = z.string().regex(/^[A-Za-z0-9+/]+=*$/)

/**
 * What a cloud place keeps beside its backups: the data key, sealed with a key made from the backup password. It is safe
 * to store anywhere; without the password it opens nothing.
 */
export const KeyFile = z.object({
  version: z.literal(1),
  keyId: z.string().regex(/^[0-9a-f]{16}$/), // tells which data key it holds, to match a place with this computer's
  salt: Base64,
  iv: Base64,
  wrapped: Base64,
  tag: Base64,
})
export type KeyFile = z.infer<typeof KeyFile>

const keyIdOf = (dataKey: Buffer) => crypto.createHash('sha256').update(dataKey).digest('hex').slice(0, 16)

export function matchesDataKey(keyFile: KeyFile, dataKey: Buffer) {
  return dataKey.length === KEY_BYTES && keyIdOf(dataKey) === keyFile.keyId
}

/** A new data key, and the key file that holds it under `password`. */
export async function newDataKey(password: string): Promise<{ dataKey: Buffer; keyFile: KeyFile }> {
  const dataKey = crypto.randomBytes(KEY_BYTES)
  return { dataKey, keyFile: await keyFileOf(dataKey, password) }
}

/** The key file that holds `dataKey` under `password`: a new password keeps every backup made before readable. */
export async function keyFileOf(dataKey: Buffer, password: string): Promise<KeyFile> {
  const salt = crypto.randomBytes(SALT_BYTES)
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv('aes-256-gcm', await scrypt(password, salt, KEY_BYTES, SCRYPT), iv)
  const wrapped = Buffer.concat([cipher.update(dataKey), cipher.final()])
  return {
    version: 1,
    keyId: keyIdOf(dataKey),
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    wrapped: wrapped.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  }
}

/** The data key in `keyFile`; throws a readable reason when `password` is not the one it was sealed with. */
export async function openKeyFile(keyFile: KeyFile, password: string): Promise<Buffer> {
  const key = await scrypt(password, Buffer.from(keyFile.salt, 'base64'), KEY_BYTES, SCRYPT)
  let dataKey: Buffer
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(keyFile.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(keyFile.tag, 'base64'))
    dataKey = Buffer.concat([decipher.update(Buffer.from(keyFile.wrapped, 'base64')), decipher.final()])
  } catch {
    throw new Error(strings().backup.errors.wrongPassword)
  }
  if (!matchesDataKey(keyFile, dataKey)) throw unreadable()
  return dataKey
}
