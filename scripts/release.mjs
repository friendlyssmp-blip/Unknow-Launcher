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

function buildInstaller(publish) {
  const command = `npx electron-builder --win nsis --publish ${publish}`
  try {
    run(command)
  } catch {
    console.warn(
      '\nPackaging failed. On Windows this is usually 7-Zip being unable to create the winCodeSign symlinks.\n' +
        'Retrying without executable resource editing. Enable Windows Developer Mode (or run as administrator)\n' +
        'if you want the app icon and version metadata embedded in the executable.'
    )
    run(`${command} -c.win.signAndEditExecutable=false`)
  }
}

/** The notes for this version, read from release-notes.md. */
function releaseNotes(version) {
  try {
    const text = fs.readFileSync('release-notes.md', 'utf8')
    const marker = `<!-- ${version} -->`
    const start = text.indexOf(marker)
    if (start < 0) return ''
    const from = start + marker.length
    const next = text.indexOf('<!--', from)
    return text.slice(from, next < 0 ? undefined : next).trim()
  } catch {
    return ''
  }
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
  const notes = releaseNotes(version)
  const notesFile = path.join('dist', 'release-notes.md')
  if (notes) {
    fs.mkdirSync('dist', { recursive: true })
    fs.writeFileSync(notesFile, `${notes}\n`)
  }

  run('npm run build')
  buildInstaller('never')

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

  // Only this version's artifacts: dist/ keeps installers from older builds and
  // uploading them would attach several setup files to the same release.
  const wanted = [`Unknow-Launcher-${version}-Setup.exe`, `Unknow-Launcher-${version}-Setup.exe.blockmap`, 'latest.yml']
  const artifacts = fs
    .readdirSync('dist')
    .filter((file) => wanted.includes(file))
    .map((file) => path.join('dist', file))

  if (!artifacts.some((file) => file.endsWith('-Setup.exe')) || !artifacts.some((file) => file.endsWith('latest.yml'))) {
    throw new Error('dist/ does not contain the setup and latest.yml for this version')
  }

  if (hasGh()) {
    const quoted = artifacts.map((file) => `"${file}"`).join(' ')
    const notesArg = notes
      ? `--notes-file "${notesFile}"`
      : `--notes "Unknow Launcher ${tag}"`
    run(`gh release create ${tag} ${quoted} --title "Unknow Launcher ${tag}" ${notesArg}`)
    console.log(`\nPublished GitHub Release ${tag}.`)
  } else {
    console.log('\ngh CLI not found. Publishing with electron-builder instead...')
    buildInstaller('always')
    console.log(`\nPublished ${tag} through electron-builder.`)
  }
} catch (error) {
  console.error('\nRelease failed:', error instanceof Error ? error.message : error)
  process.exit(1)
}
