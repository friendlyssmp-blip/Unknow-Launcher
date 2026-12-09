/**
 * A server ping must settle on its own: online, timed out or offline, never a
 * promise that never resolves, and never one slow address holding the rest.
 */
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-ping-'))
const outfile = path.join(work, 'serverPing.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/main/serverPing.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const ping = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

function varint(value) {
  const bytes = []
  let v = value
  do {
    let temp = v & 0x7f
    v >>>= 7
    if (v !== 0) temp |= 0x80
    bytes.push(temp)
  } while (v !== 0)
  return Buffer.from(bytes)
}

function statusPacket(json) {
  const text = Buffer.from(JSON.stringify(json), 'utf-8')
  const body = Buffer.concat([Buffer.from([0x00]), varint(text.length), text])
  return Buffer.concat([varint(body.length), body])
}

const servers = []
function listen(handler) {
  return new Promise((resolve) => {
    const server = net.createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      servers.push(server)
      resolve(server.address().port)
    })
  })
}

after(() => servers.forEach((server) => server.close()))

describe('server ping', () => {
  test('an online server answers with players, motd and a state', async () => {
    const port = await listen((socket) => {
      socket.once('data', () => {
        socket.write(
          statusPacket({
            version: { name: '1.21.4', protocol: 769 },
            players: { online: 12, max: 100 },
            description: { text: 'Hello §aWorld' }
          })
        )
      })
    })
    const result = await ping.pingServer(`127.0.0.1:${port}`, 2000)
    assert.equal(result.online, true)
    assert.equal(result.state, 'online')
    assert.equal(result.players.online, 12)
    assert.equal(result.motd, 'Hello World')
    assert.ok(result.checkedAt > 0)
  })

  test('a server that never answers ends as timeout, not a hang', async () => {
    const port = await listen(() => undefined)
    const started = Date.now()
    const result = await ping.pingServer(`127.0.0.1:${port}`, 300)
    assert.equal(result.online, false)
    assert.equal(result.state, 'timeout')
    assert.ok(Date.now() - started < 5000)
  })

  test('a closed port is offline', async () => {
    const port = await listen(() => undefined)
    await new Promise((resolve) => servers.pop().close(resolve))
    const result = await ping.pingServer(`127.0.0.1:${port}`, 500)
    assert.equal(result.online, false)
    assert.equal(result.state, 'offline')
  })

  test('an explicit port skips the SRV lookup', async () => {
    const resolved = await ping.resolveServerAddress('example.com:25566')
    assert.deepEqual(resolved, { host: 'example.com', port: 25566, srv: false })
  })

  test('a long list settles every address independently', async () => {
    const port = await listen((socket) => {
      socket.once('data', () => socket.write(statusPacket({ players: { online: 1, max: 2 } })))
    })
    const addresses = Array.from({ length: 12 }, (_, index) =>
      index % 3 === 0 ? `127.0.0.1:${port}` : `127.0.0.1:${port + 1 + index}`
    )
    const started = Date.now()
    const results = await Promise.all(addresses.map((address) => ping.pingServer(address, 300)))
    assert.equal(results.length, 12)
    assert.ok(results.some((entry) => entry.online))
    assert.ok(results.some((entry) => !entry.online))
    assert.ok(Date.now() - started < 8000)
  })
})
