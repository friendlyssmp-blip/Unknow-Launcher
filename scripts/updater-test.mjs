/**
 * Updater test suite.
 *
 * The helpers behind the self-update are plain Node code, so they are bundled
 * with esbuild and tested here: the attempt marker, the version comparison, the
 * installer verification and the relaunch watchdog script. No installer runs
 * and nothing touches the network.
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

describe('relaunch watchdog', () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\Programs\\unknow-launcher\\Unknow Launcher.exe'

  test('starts the installed launcher and deletes itself', () => {
    const script = updater.buildWatchdogScript(exe)
    assert.match(script, /start "" "%EXE%"/)
    assert.match(script, /del "%~f0"/)
    assert.ok(script.includes(exe.replace(/%/g, '%%')))
  })

  test('never closes a process tree or a game', () => {
    const script = updater.buildWatchdogScript(exe)
    assert.ok(!/taskkill/i.test(script))
    assert.ok(!/java/i.test(script))
  })

  test('escapes a percent sign so batch does not expand it', () => {
    const script = updater.buildWatchdogScript('C:\\100%\\launcher.exe')
    assert.ok(script.includes('C:\\100%%\\launcher.exe'))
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
