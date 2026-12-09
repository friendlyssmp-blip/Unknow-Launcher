/**
 * Duplicate detection: only exact mod ids or exact project ids group files.
 * Names that look alike must never be touched.
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-identity-'))
const outfile = path.join(work, 'modIdentity.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/modIdentity.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const identity = require(outfile)
after(() => fs.rmSync(work, { recursive: true, force: true }))

const entry = (relPath, extra = {}) => ({ relPath, ...extra })

describe('different mods with similar names', () => {
  test('Entity Texture Features and Entity Model Features are not duplicates', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/entitytexturefeatures-6.2.9.jar', {
        modId: 'entity_texture_features',
        name: 'Entity Texture Features'
      }),
      entry('mods/entitymodelfeatures-3.0.3.jar', {
        modId: 'entity_model_features',
        name: 'Entity Model Features'
      })
    ])
    assert.equal(plan.groups.length, 0)
    assert.equal(plan.remove.length, 0)
  })

  test('Sodium and Sodium Extra are not duplicates', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/sodium-0.5.8.jar', { modId: 'sodium', name: 'Sodium' }),
      entry('mods/sodium-extra-0.6.0.jar', { modId: 'sodium-extra', name: 'Sodium Extra' })
    ])
    assert.equal(plan.remove.length, 0)
  })

  test('Iris and Iris Flywheel Compat are not duplicates', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/iris-1.7.3.jar', { modId: 'iris', name: 'Iris' }),
      entry('mods/iris-flywheel-compat-1.0.jar', {
        modId: 'iris-flywheel-compat',
        name: 'Iris Flywheel Compat'
      })
    ])
    assert.equal(plan.remove.length, 0)
  })

  test('files without an id are never treated as duplicates', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/one.jar', { name: 'Thing' }),
      entry('mods/two.jar', { name: 'Thing' })
    ])
    assert.equal(plan.remove.length, 0)
  })
})

describe('real duplicates', () => {
  test('the same mod id keeps the newest compatible build', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/fabric-api-0.92.2.jar', {
        modId: 'fabric-api',
        version: '0.92.2',
        compatible: true,
        installedAt: 1_700_000_000_000
      }),
      entry('mods/fabric-api-0.91.0.jar', {
        modId: 'fabric-api',
        version: '0.91.0',
        compatible: true,
        installedAt: 1_600_000_000_000
      })
    ])
    assert.equal(plan.groups.length, 1)
    assert.equal(plan.groups[0].reason, 'mod-id')
    assert.equal(plan.groups[0].modId, 'fabric-api')
    assert.equal(plan.groups[0].keep.relPath, 'mods/fabric-api-0.92.2.jar')
    assert.deepEqual(
      plan.remove.map((row) => row.relPath),
      ['mods/fabric-api-0.91.0.jar']
    )
  })

  test('an incompatible copy is removed even when its version is newer', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/sodium-0.6.0.jar', { modId: 'sodium', version: '0.6.0', compatible: false }),
      entry('mods/sodium-0.5.8.jar', { modId: 'sodium', version: '0.5.8', compatible: true })
    ])
    assert.equal(plan.groups[0].keep.relPath, 'mods/sodium-0.5.8.jar')
  })

  test('the same exact project id groups files that lack a mod id', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/a.jar', { provider: 'modrinth', projectId: 'sodium' }),
      entry('mods/b.jar', { provider: 'modrinth', projectId: 'sodium' })
    ])
    assert.equal(plan.groups.length, 1)
    assert.equal(plan.groups[0].reason, 'project-id')
    assert.equal(plan.groups[0].projectId, 'sodium')
    assert.equal(plan.remove.length, 1)
  })

  test('duplicates under different providers are grouped by mod id', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/jei-curse.jar', { provider: 'curseforge', projectId: '238222', modId: 'jei' }),
      entry('mods/jei-modrinth.jar', { provider: 'modrinth', projectId: 'jei', modId: 'jei' })
    ])
    assert.equal(plan.groups.length, 1)
    assert.equal(plan.groups[0].modId, 'jei')
    assert.equal(plan.remove.length, 1)
  })

  test('three copies keep exactly one', () => {
    const plan = identity.planDuplicateRemoval([
      entry('mods/x-1.jar', { modId: 'x', version: '1.0.0' }),
      entry('mods/x-3.jar', { modId: 'x', version: '3.0.0' }),
      entry('mods/x-2.jar', { modId: 'x', version: '2.0.0' })
    ])
    assert.equal(plan.groups[0].keep.relPath, 'mods/x-3.jar')
    assert.equal(plan.remove.length, 2)
  })
})

describe('provider ids across CurseForge and Modrinth', () => {
  test('merging keeps both ids', () => {
    const first = identity.mergeProviderIds(undefined, 'modrinth', 'AABBCC')
    const both = identity.mergeProviderIds(first, 'curseforge', '123456')
    assert.deepEqual(both, { modrinth: 'AABBCC', curseforge: '123456' })
  })

  test('a project installed from Modrinth is installed for CurseForge too', () => {
    const items = [{ projectIds: { modrinth: 'AABBCC', curseforge: '123456' } }]
    assert.equal(identity.installedByProviderIds(items, 'curseforge', '123456'), true)
    assert.equal(identity.installedByProviderIds(items, 'modrinth', 'AABBCC'), true)
    assert.equal(identity.installedByProviderIds(items, 'curseforge', '999999'), false)
  })

  test('similar names never count as the same project', () => {
    const items = [{ projectIds: { modrinth: 'etf' } }]
    assert.equal(identity.installedByProviderIds(items, 'modrinth', 'emf'), false)
  })
})
