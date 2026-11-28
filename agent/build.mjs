#!/usr/bin/env node
/**
 * Builds the launcher-owned Java agent into resources/agent/unknow-agent.jar.
 *
 * The jar is committed because release builds must not depend on a JDK, but
 * this script rebuilds it from source whenever the agent changes:
 *
 *   npm run agent:build
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = path.join(root, 'agent', 'src')
const classesDir = path.join(root, 'agent', 'build', 'classes')
const outputDir = path.join(root, 'resources', 'agent')
const outputJar = path.join(outputDir, 'unknow-agent.jar')

function sources(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) return sources(full)
      return entry.name.endsWith('.java') ? [full] : []
    })
}

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit', cwd: root })
}

fs.rmSync(classesDir, { recursive: true, force: true })
fs.mkdirSync(classesDir, { recursive: true })
fs.mkdirSync(outputDir, { recursive: true })

const files = sources(sourceRoot)
if (!files.length) throw new Error('No agent sources found')

// Java 8 keeps the agent usable by old Minecraft versions; fall back if the
// installed JDK has dropped that target.
const releases = ['8', '11', '17']
let compiled = false
let lastError
for (const release of releases) {
  try {
    run('javac', [
      '-encoding', 'UTF-8',
      '-Xlint:-options',
      '--release', release,
      '-d', classesDir,
      ...files
    ])
    compiled = true
    console.log(`Compiled ${files.length} agent source files for Java ${release}`)
    break
  } catch (error) {
    lastError = error
    fs.rmSync(classesDir, { recursive: true, force: true })
    fs.mkdirSync(classesDir, { recursive: true })
  }
}
if (!compiled) throw lastError ?? new Error('javac failed')

fs.writeFileSync(
  path.join(root, 'agent', 'build', 'MANIFEST.MF'),
  [
    'Manifest-Version: 1.0',
    'Premain-Class: unknow.agent.AgentMain',
    'Agent-Class: unknow.agent.AgentMain',
    'Can-Redefine-Classes: true',
    'Can-Retransform-Classes: true',
    'Can-Set-Native-Method-Prefix: false',
    'Implementation-Title: Unknow Launcher Agent',
    'Implementation-Version: 1.0',
    '',
    ''
  ].join('\n')
)

fs.rmSync(outputJar, { force: true })
run('jar', [
  '--create',
  '--file', outputJar,
  '--manifest', path.join(root, 'agent', 'build', 'MANIFEST.MF'),
  '-C', classesDir, '.'
])
const size = fs.statSync(outputJar).size
console.log(`Built ${path.relative(root, outputJar)} (${(size / 1024).toFixed(1)} KiB)`)
