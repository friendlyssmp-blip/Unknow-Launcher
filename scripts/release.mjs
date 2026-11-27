#!/usr/bin/env node
/**
 * Release helper: bumps the version, builds the Windows installer,
 * commits, tags, pushes and publishes a GitHub Release.
 *
 * Usage: npm run release [patch|minor|major]
 * Requires: git remote origin and either the gh CLI (authenticated)
 * or a GH_TOKEN environment variable for electron-builder publishing.
 */
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const bump = process.argv[2] ?? 'patch'
if (!['patch', 'minor', 'major'].includes(bump)) {
  console.error(`Invalid version bump "${bump}". Use patch, minor or major.`)
  process.exit(1)
}

function run(command) {
  console.log(`\n> ${command}`)
  execSync(command, { stdio: 'inherit' })
}

function hasGh() {
  try {
    execSync('gh --version', { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

try {
  run(`npm version ${bump} --no-git-tag-version`)
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
  const version = pkg.version
  const tag = `v${version}`

  run('npm run build')
  run('npx electron-builder --win nsis --publish never')

  run('git add -A')
  run(`git commit -m "Release ${tag}"`)
  run(`git tag -f ${tag}`)

  const branch = (() => {
    try {
      return execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim() || 'main'
    } catch {
      return 'main'
    }
  })()

  run(`git push origin ${branch}`)
  run(`git push origin ${tag} --force`)

  const artifacts = fs
    .readdirSync('dist')
    .filter((file) => /\.(exe|yml|blockmap)$/i.test(file))
    .map((file) => path.join('dist', file))

  if (hasGh()) {
    const quoted = artifacts.map((file) => `"${file}"`).join(' ')
    run(`gh release create ${tag} ${quoted} --title "Unknow Launcher ${tag}" --notes "Unknow Launcher ${tag}"`)
    console.log(`\nPublished GitHub Release ${tag}.`)
  } else {
    console.log('\ngh CLI not found. Publishing with electron-builder instead...')
    run('npx electron-builder --win nsis --publish always')
    console.log(`\nPublished ${tag} through electron-builder.`)
  }
} catch (error) {
  console.error('\nRelease failed:', error instanceof Error ? error.message : error)
  process.exit(1)
}
