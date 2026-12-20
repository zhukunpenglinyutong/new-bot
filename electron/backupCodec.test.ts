// @vitest-environment node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { keyFileOf, newDataKey, openKeyFile, sealedCodec } from './backupCodec'

it('opens the data key with the password it was sealed with', async () => {
  const { dataKey, keyFile } = await newDataKey('correct horse')
  expect((await openKeyFile(keyFile, 'correct horse')).equals(dataKey)).toBe(true)
})

it('turns a wrong backup password away', async () => {
  const { keyFile } = await newDataKey('correct horse')
  await expect(openKeyFile(keyFile, 'wrong horse')).rejects.toThrow('备份密码不对')
})

it('rejects a key file whose identifier does not match the data key inside', async () => {
  const { keyFile } = await newDataKey('correct horse')
  const keyId = keyFile.keyId === '0000000000000000' ? '1111111111111111' : '0000000000000000'
  await expect(openKeyFile({ ...keyFile, keyId }, 'correct horse')).rejects.toThrow('读不出来')
})

it('keeps the same data key under a new password, so earlier backups still open', async () => {
  const { dataKey } = await newDataKey('correct horse')
  const changed = await keyFileOf(dataKey, 'battery staple')
  expect((await openKeyFile(changed, 'battery staple')).equals(dataKey)).toBe(true)
})

it('seals a file so that only the same data key opens it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codec-'))
  fs.writeFileSync(path.join(dir, 'plain'), '周报内容'.repeat(1000))
  const codec = sealedCodec((await newDataKey('correct horse')).dataKey)
  await codec.encode(fs.createReadStream(path.join(dir, 'plain')), path.join(dir, 'sealed'))
  await codec.decode(path.join(dir, 'sealed'), path.join(dir, 'opened'))
  expect(fs.readFileSync(path.join(dir, 'opened'), 'utf8')).toBe('周报内容'.repeat(1000))
  const other = sealedCodec((await newDataKey('correct horse')).dataKey)
  await expect(other.decode(path.join(dir, 'sealed'), path.join(dir, 'other'))).rejects.toThrow('读不出来')
})

it('notices a sealed file that was tampered with', async () => {
  const codec = sealedCodec((await newDataKey('correct horse')).dataKey)
  const sealed = await codec.seal(Buffer.from('the list of a day'))
  sealed[sealed.length - 20] = (sealed[sealed.length - 20] ?? 0) ^ 1
  await expect(codec.open(sealed)).rejects.toThrow('读不出来')
})
