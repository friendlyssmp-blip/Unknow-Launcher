import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * These tests exercise the decisions that keep the Microsoft session alive:
 * when to renew, how long to wait after a failure, and which failures really
 * require the user. The network code consumes exactly these functions.
 */

const dir = mkdtempSync(path.join(tmpdir(), 'unknow-session-'))
const outfile = path.join(dir, 'sessionPolicy.mjs')
await build({
  entryPoints: ['src/shared/sessionPolicy.ts'],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent'
})
const policy = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`)

test('a token far from expiry is not renewed', () => {
  const now = Date.now()
  assert.equal(policy.shouldRefresh(now + 60 * 60 * 1000, now), false)
})

test('a token inside the ten minute margin is renewed', () => {
  const now = Date.now()
  assert.equal(policy.shouldRefresh(now + 9 * 60 * 1000, now), true)
})

test('an expired or unknown token is renewed', () => {
  const now = Date.now()
  assert.equal(policy.shouldRefresh(now - 1, now), true)
  assert.equal(policy.shouldRefresh(undefined, now), true)
})

test('backoff grows and then stays capped', () => {
  assert.equal(policy.backoffDelay(0), 2000)
  assert.equal(policy.backoffDelay(1), 5000)
  assert.equal(policy.backoffDelay(2), 15000)
  assert.equal(policy.backoffDelay(3), 60000)
  assert.equal(policy.backoffDelay(99), 120000)
})

test('a revoked refresh token asks for a sign-in', () => {
  assert.equal(policy.classifyRefreshFailure(400, 'invalid_grant'), 'reauth')
  assert.equal(policy.classifyRefreshFailure(401, 'interaction_required'), 'reauth')
})

test('a broken client asks for an update, not a sign-in', () => {
  assert.equal(policy.classifyRefreshFailure(400, 'invalid_client'), 'config')
})

test('network and server failures stay transient', () => {
  assert.equal(policy.classifyRefreshFailure(503, 'server_error'), 'transient')
  assert.equal(policy.classifyRefreshFailure(429, undefined), 'transient')
  assert.equal(policy.classifyRefreshFailure(0, undefined), 'transient')
})

test.after(() => {
  rmSync(dir, { recursive: true, force: true })
})
