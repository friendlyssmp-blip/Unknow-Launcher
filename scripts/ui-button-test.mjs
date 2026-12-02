import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

/**
 * 0.9.4 removed the ripple from Button and, with it, the only place that put
 * the click handler on the <button>. `onClick` stayed destructured out of the
 * props, so the handler was dropped for every Button in the app: Update,
 * Download, Import and Accept all did nothing while the plain <button>
 * elements kept working. These checks are static on purpose: the bug is a
 * missing attribute, and rendering a component to find it would drag React
 * into the test runner.
 */

const root = path.resolve(import.meta.dirname, '..')
const renderer = path.join(root, 'src', 'renderer', 'src')

function tsxFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return tsxFiles(full)
    return entry.name.endsWith('.tsx') ? [full] : []
  })
}

/** Source of one top-level component, from its declaration to the next one. */
function componentSource(source, name) {
  const start = source.indexOf(`export function ${name}(`)
  assert.notEqual(start, -1, `${name} is declared in ui.tsx`)
  const next = source.indexOf('\nexport function ', start + 1)
  return source.slice(start, next === -1 ? source.length : next)
}

const ui = fs.readFileSync(path.join(renderer, 'components', 'ui.tsx'), 'utf8')

test('Button puts the handler it destructures on the <button>', () => {
  const block = componentSource(ui, 'Button')
  assert.match(block, /^\s+onClick,$/m, 'Button pulls onClick out of the props')
  assert.match(block, /onClick=\{onClick\}/, 'Button attaches onClick to the <button>')
})

test('IconButton keeps its handler through the props spread', () => {
  const block = componentSource(ui, 'IconButton')
  assert.doesNotMatch(block, /^\s+onClick,$/m, 'IconButton does not remove onClick from props')
  assert.match(block, /\{\.\.\.props\}/, 'IconButton spreads the props, onClick included')
})

test('every component that pulls onClick out of its props puts it back', () => {
  for (const file of tsxFiles(renderer)) {
    const source = fs.readFileSync(file, 'utf8')
    if (!/^\s+onClick,$/m.test(source)) continue
    assert.match(
      source,
      /onClick=\{onClick\}/,
      `${path.relative(root, file)} destructures onClick and must attach it`
    )
  }
})
