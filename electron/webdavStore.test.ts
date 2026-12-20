// @vitest-environment node
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createWebdavStore } from './webdavStore'

const AUTH = `Basic ${Buffer.from('me@example.com:app-password').toString('base64')}`

/** Just enough of a WebDAV server: folders, files, depth-1 listings and Basic authentication. */
function fakeWebdav() {
  const folders = new Set(['/dav/'])
  const lockedFolders = new Set<string>() // no new folder can be made inside these, like the top of a NAS
  const files = new Map<string, Buffer>()
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname)
    if (request.headers.authorization !== AUTH) return void response.writeHead(401).end()
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const parent = url.replace(/[^/]+\/?$/, '')
      switch (request.method) {
        case 'MKCOL':
          if (folders.has(url) || lockedFolders.has(parent)) return void response.writeHead(405).end()
          if (!folders.has(parent)) return void response.writeHead(409).end()
          folders.add(url)
          return void response.writeHead(201).end()
        case 'PUT':
          if (!folders.has(parent)) return void response.writeHead(409).end()
          files.set(url, Buffer.concat(chunks))
          return void response.writeHead(201).end()
        case 'GET': {
          const file = files.get(url)
          return void (file ? response.writeHead(200).end(file) : response.writeHead(404).end())
        }
        case 'DELETE':
          return void response.writeHead(files.delete(url) ? 204 : 404).end()
        case 'PROPFIND': {
          if (!folders.has(url)) return void response.writeHead(404).end()
          const inside = [...folders, ...files.keys()].filter(
            (entry) => entry !== url && entry.replace(/[^/]+\/?$/, '') === url,
          )
          const hrefs = [url, ...inside].map((entry) => `<D:response><D:href>${encodeURI(entry)}</D:href></D:response>`)
          return void response
            .writeHead(207)
            .end(`<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${hrefs.join('')}</D:multistatus>`)
        }
        default:
          return void response.writeHead(405).end()
      }
    })
  })
  return { server, files, folders, lockedFolders }
}

let fake: ReturnType<typeof fakeWebdav>
let address = ''
beforeEach(async () => {
  fake = fakeWebdav()
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve))
  const bound = fake.server.address()
  if (!bound || typeof bound === 'string') throw new Error('the fake server is not listening on a port')
  address = `http://127.0.0.1:${bound.port}/dav/`
})
afterEach(() => fake.server.close())

const connection = (folder: string) => ({ kind: 'webdav', url: address, username: 'me@example.com', folder }) as const

it('makes the folders it needs, one level at a time', async () => {
  await createWebdavStore(connection('New Bot/备份'), 'app-password').check()
  expect([...fake.folders]).toEqual(
    expect.arrayContaining(['/dav/New Bot/', '/dav/New Bot/备份/', '/dav/New Bot/备份/blobs/']),
  )
})

it('writes, lists, reads and removes files in the folder', async () => {
  const store = createWebdavStore(connection('new-bot'), 'app-password')
  await store.check()
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dav-')), 'blob')
  fs.writeFileSync(file, 'sealed content')
  await store.upload('blobs/abc', file)
  await store.write('snapshots/2026-12-01', Buffer.from('a day'))
  expect(await store.list('blobs')).toEqual(['abc'])
  expect(await store.list('snapshots')).toEqual(['2026-12-01'])
  expect((await store.read('snapshots/2026-12-01'))?.toString()).toBe('a day')
  await store.download('blobs/abc', `${file}.back`)
  expect(fs.readFileSync(`${file}.back`, 'utf8')).toBe('sealed content')
  await store.remove('blobs/abc')
  expect(await store.list('blobs')).toEqual([])
  expect(await store.read('key.json')).toBeNull()
})

it('says a wrong password plainly', async () => {
  await expect(createWebdavStore(connection(''), 'wrong').check()).rejects.toThrow('账号或密码不对')
})

it('names the folders to pick from when the top takes no new folder', async () => {
  fake.folders.add('/dav/home/')
  fake.lockedFolders.add('/dav/')
  await expect(createWebdavStore(connection('new-bot'), 'app-password').check()).rejects.toThrow('这里有：home')
})

it('says it cannot find an address with no folder there, a typo in it say', async () => {
  const store = createWebdavStore({ ...connection('new-bot'), url: address.replace('/dav/', '/dva/') }, 'app-password')
  await expect(store.check()).rejects.toThrow('找不到这个地址')
})

it('refuses an address that is not WebDAV, like the web page of a NAS', async () => {
  const page = http.createServer((_, response) => void response.writeHead(405).end())
  await new Promise<void>((resolve) => page.listen(0, '127.0.0.1', resolve))
  const bound = page.address()
  if (!bound || typeof bound === 'string') throw new Error('the page server is not listening on a port')
  const store = createWebdavStore({ ...connection('new-bot'), url: `http://127.0.0.1:${bound.port}/` }, 'app-password')
  await expect(store.check()).rejects.toThrow('不是 WebDAV')
  page.close()
})

it('says it cannot reach a server that is not there', async () => {
  fake.server.close()
  await expect(createWebdavStore(connection(''), 'app-password').check()).rejects.toThrow('连不上 127.0.0.1')
})
