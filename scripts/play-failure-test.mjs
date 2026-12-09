/**
 * Play failures must name the step and the host, and the diagnostics report
 * must never carry a token or the user's name.
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-failure-'))
const outfile = path.join(work, 'playFailure.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/playFailure.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const failures = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

const build = failures.buildFailure

describe('stage mapping', () => {
  test('every download host maps to the step that uses it', () => {
    assert.equal(failures.stageForHost('libraries.minecraft.net'), 'libraries')
    assert.equal(failures.stageForHost('resources.download.minecraft.net'), 'assets')
    assert.equal(failures.stageForHost('piston-meta.mojang.com'), 'version')
    assert.equal(failures.stageForHost('piston-data.mojang.com'), 'client')
    assert.equal(failures.stageForHost('api.adoptium.net'), 'java')
    assert.equal(failures.stageForHost('meta.fabricmc.net'), 'loader')
    assert.equal(failures.stageForHost('api.modrinth.com'), 'mods')
    assert.equal(failures.stageForHost('login.microsoftonline.com'), 'auth')
  })

  test('URL and host are read from the same value', () => {
    const failure = build({ message: 'HTTP 403', url: 'https://libraries.minecraft.net/a.jar', status: 403 })
    assert.equal(failure.stage, 'libraries')
    assert.equal(failure.host, 'libraries.minecraft.net')
    assert.equal(failure.httpStatus, 403)
  })
})

describe('messages and hints', () => {
  test('a 403 names the host and points at antivirus or VPN', () => {
    const failure = build({
      message: 'HTTP 403',
      url: 'https://libraries.minecraft.net/org/lwjgl/lwjgl/3.3.1/lwjgl-3.3.1.jar',
      status: 403
    })
    assert.match(failure.message, /libraries\.minecraft\.net/)
    assert.match(failure.message, /HTTP 403/)
    assert.match(failure.message, /antivirus|VPN/i)
    assert.equal(failure.retryable, false)
  })

  test('429 is retryable and asks for a pause', () => {
    const failure = build({ message: 'HTTP 429', url: 'https://api.modrinth.com/v2/search', status: 429 })
    assert.equal(failure.retryable, true)
    assert.match(failure.message, /rate limit/i)
  })

  test('500 is retryable, 401 on auth asks to sign in again', () => {
    assert.equal(build({ message: 'HTTP 500', url: 'https://piston-meta.mojang.com/x', status: 500 }).retryable, true)
    const auth = build({ message: 'HTTP 401', url: 'https://api.minecraftservices.com/x', status: 401 })
    assert.match(auth.message, /Sign in again/i)
  })

  test('DNS, TLS and timeout failures are classified, not raw', () => {
    assert.equal(build({ message: 'getaddrinfo ENOTFOUND libraries.minecraft.net' }).code, 'dns')
    assert.equal(build({ message: 'unable to verify the first certificate' }).code, 'tls')
    assert.equal(build({ message: 'The operation was aborted due to timeout' }).code, 'timeout')
    assert.equal(build({ message: 'connect ECONNREFUSED 1.2.3.4:443' }).code, 'connection')
  })

  test('a truncated download is a size failure and is retryable', () => {
    const failure = build({ message: 'Download stopped early', url: 'https://piston-data.mojang.com/client.jar', code: 'size' })
    assert.equal(failure.code, 'size')
    assert.equal(failure.retryable, true)
    assert.match(failure.message, /stopped early/i)
  })

  test('an existing structured failure is passed through untouched', () => {
    const first = build({ message: 'HTTP 403', url: 'https://libraries.minecraft.net/x', status: 403 })
    const wrapped = failures.asPlayFailure(new failures.PlayFailureError(first), 'https://other.host/x')
    assert.equal(wrapped.failure.host, 'libraries.minecraft.net')
    assert.equal(wrapped.message, first.message)
  })
})

describe('redaction', () => {
  test('the user folder becomes %USERPROFILE%', () => {
    const home = 'C:\\Users\\José Pérez'
    const text = failures.redactText(`open ${home}\\AppData\\Roaming\\file.jar`, home)
    assert.match(text, /%USERPROFILE%/)
    assert.doesNotMatch(text, /José Pérez/)
  })

  test('tokens, bearer headers and e-mails never reach the report', () => {
    const text = failures.redactText(
      [
        'access_token=abc123secret',
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9',
        'user someone@example.com failed',
        'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
      ].join('\n')
    )
    assert.doesNotMatch(text, /abc123secret/)
    assert.doesNotMatch(text, /someone@example\.com/)
    assert.doesNotMatch(text, /eyJhbGciOiJIUzI1NiJ9/)
  })
})
