/**
 * Updater test suite.
 *
 * The helpers behind the self-update are plain Node code, so they are bundled
 * with esbuild and tested here: the attempt marker, the version comparison, the
 * installer verification and the relaunch guard. No installer runs and
 * nothing touches the network.
 *
 *   npm test
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-updater-'))
const BUNDLE = path.join(work, 'updater-files.cjs')

await esbuild.build({
  entryPoints: [path.join(projectRoot, 'src/main/updateFiles.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: BUNDLE,
  logLevel: 'silent'
})

const updater = require(BUNDLE)

after(() => {
  try {
    fs.rmSync(work, { recursive: true, force: true })
  } catch {
    // the temp folder is disposable
  }
})

const installerFile = path.join(work, 'setup.exe')
const installerBytes = Buffer.from('not a real setup, only bytes for the check')
fs.writeFileSync(installerFile, installerBytes)
const installerSha = crypto.createHash('sha512').update(installerBytes).digest('base64')

describe('update attempt marker', () => {
  test('round-trips the version that was updating and the one it targeted', () => {
    const raw = updater.serializePendingUpdate({ from: '0.4.2', to: '0.4.3', at: 1700000000000 })
    assert.deepEqual(updater.parsePendingUpdate(raw), { from: '0.4.2', to: '0.4.3', at: 1700000000000 })
  })

  test('ignores an empty, broken or version-less file', () => {
    assert.equal(updater.parsePendingUpdate(undefined), null)
    assert.equal(updater.parsePendingUpdate(''), null)
    assert.equal(updater.parsePendingUpdate('{not json'), null)
    assert.equal(updater.parsePendingUpdate('{"from":"0.4.2"}'), null)
    assert.equal(updater.parsePendingUpdate('{"from":"0.4.2","to":"latest"}'), null)
  })
})

describe('did the update land', () => {
  test('an older build is still pending, the target or newer is not', () => {
    assert.equal(updater.isUpdateStillPending('0.4.2', '0.4.3'), true)
    assert.equal(updater.isUpdateStillPending('0.4.3', '0.4.3'), false)
    assert.equal(updater.isUpdateStillPending('0.4.4', '0.4.3'), false)
    assert.equal(updater.isUpdateStillPending('not-a-version', '0.4.3'), false)
  })
})

describe('installer verification', () => {
  test('accepts a file that matches size and sha512', async () => {
    const result = await updater.verifyInstaller(installerFile, { size: installerBytes.length, sha512: installerSha })
    assert.equal(result.ok, true)
  })

  test('refuses a truncated download', async () => {
    const result = await updater.verifyInstaller(installerFile, { size: installerBytes.length + 1, sha512: installerSha })
    assert.equal(result.ok, false)
    assert.match(result.reason, /latest\.yml says/)
  })

  test('refuses a file with the wrong checksum', async () => {
    const result = await updater.verifyInstaller(installerFile, { sha512: 'AAAA' })
    assert.equal(result.ok, false)
    assert.match(result.reason, /checksum/)
  })

  test('refuses a missing or empty installer', async () => {
    const missing = await updater.verifyInstaller(path.join(work, 'nope.exe'), { size: 10 })
    assert.equal(missing.ok, false)
    assert.match(missing.reason, /missing/)
    const empty = path.join(work, 'empty.exe')
    fs.writeFileSync(empty, '')
    assert.equal((await updater.verifyInstaller(empty, {})).ok, false)
  })
})

describe('relaunch guard', () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\Programs\\unknow-launcher\\Unknow Launcher.exe'
  const request = {
    launcherPid: 1234,
    exePath: exe,
    setupPid: 4321,
    target: '0.5.5',
    userData: path.join(work, 'user-data'),
    logsDir: path.join(work, 'user-data', 'logs'),
    host: exe
  }

  test('round-trips the request without a shell', () => {
    assert.deepEqual(updater.parseWatchdogArgs(['app', updater.WATCHDOG_FLAG, updater.serializeWatchdogRequest(request)]), request)
    assert.equal(updater.isWatchdogRun(['app', updater.WATCHDOG_FLAG]), true)
    assert.equal(updater.isWatchdogRun(['app']), false)
  })

  test('ignores an incomplete or invalid request', () => {
    assert.equal(updater.parseWatchdogArgs([updater.WATCHDOG_FLAG]), null)
    assert.equal(updater.parseWatchdogArgs([updater.WATCHDOG_FLAG, '{not json']), null)
    assert.equal(updater.parseWatchdogArgs([updater.WATCHDOG_FLAG, JSON.stringify({ ...request, target: 'latest' })]), null)
    assert.equal(updater.parseWatchdogArgs([updater.WATCHDOG_FLAG, JSON.stringify({ ...request, launcherPid: 0 })]), null)
  })

  test('one guard per update and never a second relaunch of the same version', () => {
    const now = 1_700_000_000_000
    assert.deepEqual(updater.decideWatchdog(null, null, '0.5.5', now), { arm: true })

    const live = updater.decideWatchdog(null, { pid: 99, target: '0.5.5', at: now - 1000 }, '0.5.5', now, () => true)
    assert.equal(live.arm, false)
    assert.match(live.reason, /already waiting/)

    const dead = updater.decideWatchdog(null, { pid: 99, target: '0.5.5', at: now - 1000 }, '0.5.5', now, () => false)
    assert.equal(dead.arm, true)

    const already = updater.decideWatchdog({ target: '0.5.5', at: now - 1000, launched: true }, null, '0.5.5', now)
    assert.equal(already.arm, false)

    const expired = updater.decideWatchdog(
      { target: '0.5.5', at: now - updater.WATCHDOG_STATE_WINDOW - 1, launched: true },
      null,
      '0.5.5',
      now
    )
    assert.equal(expired.arm, true)

    const other = updater.decideWatchdog({ target: '0.5.4', at: now - 1000, launched: true }, null, '0.5.5', now)
    assert.equal(other.arm, true)
  })

  test('checks a pid natively, without listing processes', () => {
    assert.equal(updater.isProcessAlive(process.pid), true)
    assert.equal(updater.isProcessAlive(0), false)
    assert.equal(updater.isProcessAlive(999999999), false)
  })

  test('startup removes the old batch guard and a dead lock', () => {
    const dir = path.join(work, 'stale')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'update-watchdog.cmd'), '@echo off\r\n:loop\r\ngoto loop\r\n')
    fs.writeFileSync(
      path.join(dir, 'update-watchdog.lock'),
      JSON.stringify({ pid: 999999999, target: '0.5.4', at: Date.now() })
    )
    const removed = updater.cleanStaleWatchdogFiles(dir)
    assert.ok(removed.includes('update-watchdog.cmd'))
    assert.ok(removed.includes('update-watchdog.lock'))
    assert.equal(fs.existsSync(path.join(dir, 'update-watchdog.cmd')), false)
  })

  test('nothing in the guard goes through a shell or a visible console', () => {
    const source = fs.readFileSync(path.join(projectRoot, 'src/main/updateFiles.ts'), 'utf-8')
    assert.ok(!/tasklist|find \/I|cmd\.exe|timeout \/t|\bstart ""/i.test(source))
    assert.equal(updater.buildWatchdogScript, undefined)
  })
})

describe('setup log tail', () => {
  test('returns the last lines and survives a missing file', () => {
    const log = path.join(work, 'setup.log')
    fs.writeFileSync(log, 'one\r\ntwo\r\nthree\r\nfour\r\n')
    assert.equal(updater.readTail(log, 2), 'three\nfour')
    assert.equal(updater.readTail(path.join(work, 'absent.log')), '')
  })
})
