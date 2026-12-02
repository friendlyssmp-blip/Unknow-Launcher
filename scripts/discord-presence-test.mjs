import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

/**
 * Discord Rich Presence is network-facing and privacy-facing at the same time,
 * so these checks are static on the files that make it work. A presence that
 * sends too much, sends too often, or never lets go of Discord is the kind of
 * bug that only shows up on somebody else's profile, which is not something a
 * test can visit.
 */

const root = path.resolve(import.meta.dirname, '..')
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8')
const rpc = read('src', 'main', 'rpc.ts')
const types = read('src', 'shared', 'types.ts')
const defaults = read('src', 'shared', 'defaults.ts')
const main = read('src', 'main', 'index.ts')
const ipc = read('src', 'main', 'ipc.ts')
const settingsIndex = read('src', 'renderer', 'src', 'lib', 'settingsIndex.ts')
const general = read('src', 'renderer', 'src', 'pages', 'settings', 'general.tsx')
const app = read('src', 'renderer', 'src', 'App.tsx')
const preload = read('src', 'preload', 'index.ts')
const pkg = JSON.parse(read('package.json'))

test('presence uses a maintained client, not a hand-rolled pipe', () => {
  assert.ok(pkg.dependencies['@xhayper/discord-rpc'], 'the RPC client is a runtime dependency')
  assert.match(rpc, /import \{ Client, type SetActivity \} from '@xhayper\/discord-rpc'/)
  assert.doesNotMatch(rpc, /node:net/, 'the socket layer belongs to the library now')
})

test('the public application id ships, and an override still wins', () => {
  assert.match(rpc, /const DEFAULT_CLIENT_ID = '1577789853297414256'/)
  assert.match(rpc, /process\.env\.DISCORD_CLIENT_ID/)
  assert.match(rpc, /discord-client\.json/)
  assert.match(rpc, /return DEFAULT_CLIENT_ID/)
})

test('no token, secret or password can reach the client', () => {
  assert.doesNotMatch(rpc, /clientSecret/)
  assert.doesNotMatch(rpc, /DISCORD_TOKEN|access_?token|Bearer\s|refreshToken/i)
  assert.doesNotMatch(rpc, /gh[pousr]_/)
  assert.doesNotMatch(rpc, /password/i)
})

test('an update is sent at most once every 15 seconds, from one timer', () => {
  assert.match(rpc, /const SEND_INTERVAL_MS = 15_000/)
  assert.match(rpc, /Math\.max\(0, SEND_INTERVAL_MS - \(Date\.now\(\) - this\.lastSentAt\)\)/)
  const timers = [...rpc.matchAll(/setTimeout\(/g)].length
  assert.equal(timers, 3, 'one send timer, one retry timer and the connect timeout')
  assert.match(
    rpc,
    /if \(!this\.delivered && !this\.sending\)/,
    'a state that already arrived is never resent on ready'
  )
  assert.match(rpc, /if \(!this\.enabled \|\| this\.stopped \|\| this\.sending\) return/, 'one send at a time')
})

test('Discord closed is quiet, and the retries back off', () => {
  assert.match(rpc, /const RETRY_DELAYS = \[30_000, 60_000, 120_000, 300_000\]/)
  assert.match(rpc, /client\.on\('disconnected'/)
  assert.doesNotMatch(rpc, /throw new Error\('Discord is not running'\)/)
})

test('connecting never blocks: it races a timeout', () => {
  assert.match(rpc, /const CONNECT_TIMEOUT_MS = 8_000/)
  assert.match(rpc, /Promise\.race\(\[/)
})

test('turning the setting off clears the profile and releases the client', () => {
  assert.match(rpc, /clearActivity\(\)/)
  assert.match(rpc, /client\.destroy\(\)/)
  assert.match(ipc, /discordRpc\.refresh\(\)/, 'settings:update applies the change at once')
  assert.match(general, /Turning it off removes the presence immediately/)
})

test('the launcher, the game and the tasks all feed one state', () => {
  assert.match(main, /discordRpc\.setGame\(\{/)
  assert.match(main, /discordRpc\.setGame\(null\)/)
  assert.match(main, /discordRpc\.setLaunching\(/)
  assert.match(main, /discordRpc\.setProgress\('Installing mods'/)
  assert.match(main, /discordRpc\.clearProgress\(\)/)
  assert.match(main, /discordRpc\.start\('Home'\)/)
  assert.match(main, /discordRpc\.shutdown\(\)/, 'quitting releases the presence')
  assert.match(app, /window\.api\.rpc\.setSection\(route\.page\)/, 'the router is the source of the section')
})

test('the loader label is Fabric, never Legacy Fabric', () => {
  assert.match(rpc, /legacyfabric: 'Fabric'/)
  assert.doesNotMatch(rpc, /Legacy Fabric/)
  assert.match(rpc, /legacyfabric: 'fabric'/, 'both Fabric flavours use the fabric art asset')
})

test('the activity carries a short label and the app logo, nothing personal', () => {
  const activity = rpc.slice(rpc.indexOf('private activity('), rpc.indexOf('private async send('))
  assert.match(activity, /largeImageKey: 'app_logo'/)
  assert.match(activity, /smallImageKey: LOADER_ASSET\[this\.game\.loader\]/)
  assert.match(activity, /Browsing the launcher/)
  assert.match(activity, /details: `Playing \$\{this\.game\.name\}`/)
  assert.match(activity, /startTimestamp: this\.game\.startedAt/)
  for (const forbidden of ['partyId', 'joinSecret', 'spectateSecret', 'matchSecret']) {
    assert.ok(!activity.includes(forbidden), `the activity does not set ${forbidden}`)
  }
  for (const forbidden of ['getActiveAccount', 'javaPath', 'instancesDir', 'configs', 'mods']) {
    assert.ok(!activity.includes(forbidden), `the activity never reads ${forbidden}`)
  }
})

test('only https buttons, and no more than two', () => {
  assert.match(rpc, /buttons: \[\{ label: 'Get Unknow Launcher', url: REPO_URL \}\]/)
  assert.match(rpc, /const REPO_URL = 'https:\/\/github\.com\/friendlyssmp-blip\/Unknow-Launcher'/)
  const buttons = [...rpc.matchAll(/buttons: \[/g)].length
  assert.equal(buttons, 1, 'the buttons are declared in one place')
})

test('one switch is the whole setting, and it defaults to on', () => {
  assert.match(types, /discordRpc: boolean/)
  assert.match(defaults, /discordRpc: true/)
  // Presence always carries the instance, the timer and the browsing states;
  // there are no extra switches, so none of these may come back.
  for (const retired of ['discordShowInstance', 'discordShowTime', 'discordShowActivity', 'discordShowServer']) {
    assert.ok(!types.includes(retired), `${retired} is not a setting`)
    assert.ok(!defaults.includes(retired), `${retired} has no default`)
    assert.ok(!rpc.includes(retired), `${retired} does not change what is sent`)
  }
})

test('the panel keeps one row, and the retired rows are gone', () => {
  assert.ok(settingsIndex.includes("id: 'general-discord-rpc'"), 'the switch is indexed for Ctrl+K')
  assert.ok(general.includes('id="general-discord-rpc"'), 'the switch is a row in Settings')
  for (const removed of [
    'general-discord-instance',
    'general-discord-time',
    'general-discord-activity',
    'general-discord-test'
  ]) {
    assert.ok(!settingsIndex.includes(removed), `${removed} left the search index`)
    assert.ok(!general.includes(removed), `${removed} left the panel`)
  }
  assert.ok(!general.includes('Test presence'), 'there is no test button to explain')
})

test('the renderer can only name a page, not write the presence', () => {
  assert.match(preload, /setSection: \(section\) => ipcRenderer\.invoke\('rpc:set-section', section\)/)
  assert.doesNotMatch(preload, /rpc:set-activity/)
  assert.match(ipc, /discordRpc\.setSection\(String\(section\)\.slice\(0, 32\)\)/)
})
