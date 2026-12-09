#!/usr/bin/env node
/**
 * Focused trace of one scenario: aggregates the Chrome trace events by name so
 * the cost is attributed to a cause (script, style, layout, paint, compositing,
 * image decode) instead of guessed.
 *
 *   node scripts/perf-trace.mjs scroll 3000
 *   node scripts/perf-trace.mjs churn 3000
 */
const PORT = Number(process.env.PERF_PORT ?? 9222)
const scenario = process.argv[2] ?? 'idle'
const ms = Number(process.argv[3] ?? 3000)

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = targets.find((target) => target.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
const events = []
ws.onmessage = (event) => {
  const message = JSON.parse(event.data)
  if (message.method === 'Tracing.dataCollected') events.push(...message.params.value)
  if (message.method === 'Tracing.tracingComplete') {
    for (const waiter of pending.get('complete') ?? []) waiter()
    pending.delete('complete')
  }
  const waiter = pending.get(message.id)
  if (waiter) {
    pending.delete(message.id)
    waiter(message.result ?? message.error)
  }
}
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const next = ++id
    pending.set(next, resolve)
    ws.send(JSON.stringify({ id: next, method, params }))
  })
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  })
  return result?.result?.value
}

await send('Page.enable')
await send('Runtime.enable')
await send('Page.bringToFront')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })

const WORK = `window.__traceRun(${JSON.stringify(scenario)}, ${ms})`

const ready = await evaluate('typeof window.__traceRun === "function"')
if (!ready) {
  // Same helpers as the audit, trimmed to what this trace needs.
  await evaluate(`window.__traceRun = async (name, ms) => {
    const scroller = () => {
      let best = null
      for (const node of document.querySelectorAll('main, div')) {
        const style = getComputedStyle(node)
        if (!/auto|scroll/.test(style.overflowY)) continue
        if (node.scrollHeight - node.clientHeight < 200) continue
        if (!best || node.scrollHeight > best.scrollHeight) best = node
      }
      return best
    }
    const target = name === 'scroll' ? scroller() : null
    const start = performance.now()
    await new Promise((resolve) => {
      let step = 0
      const timer = setInterval(() => {
        if (target) { step += 220; target.scrollTop = step % Math.max(1, target.scrollHeight - target.clientHeight) }
        if (name === 'churn') for (let i = 0; i < 8; i += 1) window.dispatchEvent(new Event('focus'))
        if (performance.now() - start >= ms) { clearInterval(timer); resolve() }
      }, 100)
    })
    return true
  }`)
}

const done = new Promise((resolve) => {
  pending.set('complete', [...(pending.get('complete') ?? []), resolve])
})
await send('Tracing.start', {
  traceConfig: {
    includedCategories: [
      'devtools.timeline',
      'disabled-by-default-devtools.timeline',
      'disabled-by-default-devtools.timeline.frame',
      'blink.user_timing',
      'cc',
      'gpu',
      'v8'
    ]
  },
  transferMode: 'ReportEvents'
})
await evaluate(WORK)
await send('Tracing.end')
await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 20000))])

const totals = new Map()
for (const event of events) {
  if (event.ph !== 'X' || !event.dur) continue
  totals.set(event.name, (totals.get(event.name) ?? 0) + event.dur / 1000)
}
const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22)
console.log(`trace "${scenario}" over ${ms} ms, ${events.length} events`)
for (const [name, total] of ranked) {
  console.log(`${total.toFixed(1).padStart(9)} ms  ${name}`)
}
const long = events
  .filter((event) => event.ph === 'X' && (event.dur ?? 0) > 30000)
  .sort((a, b) => b.dur - a.dur)
  .slice(0, 10)
console.log('\nlongest single events')
for (const event of long) {
  console.log(
    `${(event.dur / 1000).toFixed(1).padStart(9)} ms  ${event.name} ${event.args?.data?.functionName ?? ''}`
  )
}
process.exit(0)
