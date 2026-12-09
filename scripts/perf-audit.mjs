/**
 * Real performance audit for the launcher window, driven over the Chrome
 * DevTools Protocol. It talks to an already running instance started with
 * `--remote-debugging-port=9222`, walks every screen, samples frames, long
 * tasks, DOM mutations, heap and the main-process snapshot, and writes one JSON
 * file plus one screenshot per screen.
 *
 *   npx electron . --remote-debugging-port=9222
 *   node scripts/perf-audit.mjs before
 *   node scripts/perf-audit.mjs after
 *
 * The numbers are real measurements of this machine. Frame times are only
 * comparable between runs made in the same session: a software rasterizer (no
 * GPU available) is much slower than the user's desktop, so the before/after
 * ratio matters more than the absolute FPS.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.PERF_PORT ?? 9222)
const label = process.argv[2] ?? 'run'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'agent', 'perf')
fs.mkdirSync(outDir, { recursive: true })

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.next = 1
    this.pending = new Map()
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data)
      const waiter = this.pending.get(message.id)
      if (!waiter) return
      this.pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    }
  }

  static async connect(url) {
    const ws = new WebSocket(url)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = () => reject(new Error('Could not open the DevTools socket'))
    })
    return new Cdp(ws)
  }

  send(method, params = {}) {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (result.exceptionDetails) {
      throw new Error(
        `Renderer exception: ${result.exceptionDetails.text} ${JSON.stringify(
          result.exceptionDetails.exception?.description ?? ''
        ).slice(0, 300)}`
      )
    }
    return result.result.value
  }
}

const HELPERS = `(() => {
  if (window.__audit) return true
  const clickText = (text) => {
    const wanted = text.toLowerCase()
    const nodes = [...document.querySelectorAll('button, a, [role="button"]')]
    const target = nodes.find((node) => {
      const label = (node.getAttribute('aria-label') || node.textContent || '').trim().toLowerCase()
      return node.offsetParent !== null && label.startsWith(wanted)
    })
    if (!target) return false
    target.click()
    return true
  }
  const scroller = () => {
    let best = null
    for (const node of document.querySelectorAll('main, [data-scroll], div')) {
      const style = getComputedStyle(node)
      if (!/auto|scroll/.test(style.overflowY)) continue
      if (node.scrollHeight - node.clientHeight < 200) continue
      if (!best || node.scrollHeight > best.scrollHeight) best = node
    }
    return best
  }
  const pct = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0
  window.__audit = {
    clickText,
    scrollerHeight: () => { const node = scroller(); return node ? node.scrollHeight - node.clientHeight : 0 },
    /**
     * Runs a workload for a wall-clock window and reports what it cost. Frame
     * production is not measurable when the window is occluded (rAF is gated by
     * the compositor), so the cost is read from the renderer's own counters:
     * task time, script time, layout, style recalculation and long tasks.
     */
    async sample(ms, options = {}) {
      const longTasks = []
      let mutations = 0
      const observer = new MutationObserver((records) => { mutations += records.length })
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
      const perfObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration)
      })
      try { perfObserver.observe({ type: 'longtask', buffered: false }) } catch {}
      const scroll = options.scroll ? scroller() : null
      let churn = 0
      const frames = []
      let counting = true
      let lastFrame = performance.now()
      const count = (now) => {
        frames.push(now - lastFrame)
        lastFrame = now
        if (counting) requestAnimationFrame(count)
      }
      requestAnimationFrame(count)
      const start = performance.now()
      await new Promise((resolve) => {
        let step = 0
        const timer = setInterval(() => {
          if (scroll) {
            step += 220
            scroll.scrollTop = step % Math.max(1, scroll.scrollHeight - scroll.clientHeight)
          }
          if (options.churn) {
            // A store update (download tick, task tick, focus) that every
            // component listens to: the real cost of the whole-tree renders.
            for (let index = 0; index < 8; index += 1) {
              window.dispatchEvent(new Event('focus'))
              churn += 1
            }
          }
          if (performance.now() - start >= ms) {
            clearInterval(timer)
            resolve()
          }
        }, 100)
      })
      counting = false
      observer.disconnect()
      perfObserver.disconnect()
      const elapsed = performance.now() - start
      const sorted = [...frames].sort((a, b) => a - b)
      const pct = (values, p) => values[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0
      return {
        ms,
        churn,
        fps: Number(((frames.length * 1000) / Math.max(1, elapsed)).toFixed(1)),
        p95Frame: Number(pct(sorted, 0.95).toFixed(1)),
        maxFrame: Number(Math.max(0, ...frames).toFixed(1)),
        drops: frames.filter((value) => value > 25).length,
        longTasks: longTasks.length,
        maxLongTask: Number(Math.max(0, ...longTasks).toFixed(1)),
        longTaskTotal: Number(longTasks.reduce((sum, value) => sum + value, 0).toFixed(1)),
        mutations,
        nodes: document.getElementsByTagName('*').length,
        heapMb: performance.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)) : null,
        images: document.images.length,
        brokenImages: [...document.images].filter((image) => image.complete && image.naturalWidth === 0).length,
        brokenSrcs: [...document.images].filter((image) => image.complete && image.naturalWidth === 0).map((image) => image.currentSrc || image.src).slice(0, 12)
      }
    }
  }
  return true
})()`

async function list() {
  const response = await fetch(`http://127.0.0.1:${PORT}/json/list`)
  const targets = await response.json()
  const page = targets.find((target) => target.type === 'page')
  if (!page) throw new Error('The launcher window is not exposing a page target')
  return page
}

async function waitForShell(cdp) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const ready = await cdp.evaluate(
      `Boolean(document.querySelector('main')) && document.querySelectorAll('button').length > 4`
    )
    if (ready) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

const SCREENS = [
  { name: 'home', label: 'Home' },
  { name: 'instances', label: 'Instances' },
  { name: 'discover', label: 'Discover' },
  { name: 'browse', label: 'Browse' },
  { name: 'servers', label: 'Servers' },
  { name: 'skins', label: 'Skins' },
  { name: 'downloads', label: 'Downloads' },
  { name: 'settings', label: 'Settings' }
]

const page = await list()
const cdp = await Cdp.connect(page.webSocketDebuggerUrl)
await cdp.send('Page.enable')
await cdp.send('Runtime.enable')
await cdp.send('Performance.enable')
// An occluded window would throttle rAF to zero frames and fake a perfect score.
await cdp.send('Page.bringToFront')
await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined)
if (!(await waitForShell(cdp))) throw new Error('The launcher shell never finished loading')
await cdp.evaluate(HELPERS)

const report = {
  label,
  at: new Date().toISOString(),
  startedVersion: await cdp.evaluate(`navigator.userAgent`),
  screens: []
}

/** Runs one workload and adds the renderer counters Delta: what it cost. */
async function sample(cdp, options = {}) {
  const before = await cdp.send('Performance.getMetrics')
  const from = Object.fromEntries(before.metrics.map((metric) => [metric.name, metric.value]))
  const local = await cdp.evaluate(`window.__audit.sample(3000, ${JSON.stringify(options)})`)
  const after = await cdp.send('Performance.getMetrics')
  const to = Object.fromEntries(after.metrics.map((metric) => [metric.name, metric.value]))
  const delta = (name) => Number((((to[name] ?? 0) - (from[name] ?? 0)) * 1000).toFixed(1))
  return {
    ...local,
    taskMs: delta('TaskDuration'),
    scriptMs: delta('ScriptDuration'),
    layoutMs: delta('LayoutDuration'),
    styleMs: delta('RecalcStyleDuration'),
    layoutCount: Math.round((to.LayoutCount ?? 0) - (from.LayoutCount ?? 0)),
    styleCount: Math.round((to.RecalcStyleCount ?? 0) - (from.RecalcStyleCount ?? 0))
  }
}

async function mainSnapshot() {
  try {
    return await cdp.evaluate(`window.api.app.perf()`)
  } catch {
    return null
  }
}

for (const screen of SCREENS) {
  const clicked = await cdp.evaluate(`window.__audit.clickText(${JSON.stringify(screen.label)})`)
  await new Promise((resolve) => setTimeout(resolve, 1500))
  const entry = { screen: screen.name, clicked, ...(await sample(cdp)) }
  entry.main = await mainSnapshot()
  for (const option of [
    { key: 'scroll', scroll: true },
    { key: 'churn', churn: true }
  ]) {
    if (option.key === 'churn' && screen.name !== 'browse') continue
    entry[option.key] = await sample(cdp, { [option.key]: true })
  }
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(
    path.join(outDir, `${label}-${screen.name}.png`),
    Buffer.from(shot.data, 'base64')
  )
  report.screens.push(entry)
  const line = (name, value) =>
    `${name}: ${value.fps} fps, p95 ${value.p95Frame} ms, drops ${value.drops} | task ${value.taskMs} ms, long ${value.longTasks} (max ${value.maxLongTask} ms), mutations ${value.mutations}, layout ${value.layoutCount}, style ${value.styleCount}, nodes ${value.nodes}, heap ${value.heapMb} MB`
  console.log(line(screen.name, entry))
  if (entry.scroll) console.log(`  ${line('scroll', entry.scroll)}`)
  if (entry.churn) console.log(`  ${line('store churn (60 updates/s)', entry.churn)}`)
  if (entry.brokenImages || entry.scroll?.brokenImages) {
    console.log(`  broken images: ${entry.brokenImages} ${JSON.stringify(entry.brokenSrcs)}`)
  }
}

fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(report, null, 2))
console.log(`\nwrote ${path.join(outDir, `${label}.json`)} and ${SCREENS.length} screenshots`)
process.exit(0)
