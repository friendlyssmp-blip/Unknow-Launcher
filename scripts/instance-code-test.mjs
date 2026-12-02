/**
 * Instance code suite: the versioned schema, both code shapes and the archive
 * extractor that every import goes through.
 *
 *   npm test
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const AdmZip = require('adm-zip')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-code-'))

function bundle(entry, name) {
  const outfile = path.join(work, name)
  esbuild.buildSync({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile,
    logLevel: 'silent'
  })
  return require(outfile)
}

const schema = bundle('src/shared/instanceCode.ts', 'instance-code.cjs')
const codec = bundle('src/main/instanceCodec.ts', 'instance-codec.cjs')
const safeZip = bundle('src/main/safeZip.ts', 'safe-zip.cjs')
const storageModel = bundle('src/shared/storageModel.ts', 'storage-model.cjs')

after(() => fs.rmSync(work, { recursive: true, force: true }))

function document(overrides = {}) {
  return {
    schemaVersion: schema.INSTANCE_CODE_SCHEMA,
    kind: schema.INSTANCE_CODE_KIND,
    name: 'Fabric Adventure',
    mcVersion: '1.21.1',
    loader: 'fabric',
    loaderVersion: '0.16.9',
    mods: [
      { provider: 'modrinth', projectId: 'fabric-api', fileId: 'abc123', sha1: 'a'.repeat(40) },
      { provider: 'curseforge', projectId: '238222', fileId: '5123456' }
    ],
    files: [{ path: 'config/example.json', text: '{"enabled":true}' }],
    builtAt: 1_700_000_000_000,
    launcher: 'Unknow Launcher 0.9.0',
    ...overrides
  }
}

describe('schema', () => {
  test('a complete code passes and is normalised', () => {
    const result = schema.validateInstanceCode(document())
    assert.equal(result.ok, true)
    assert.equal(result.code.name, 'Fabric Adventure')
    assert.equal(result.code.mods.length, 2)
    assert.equal(result.code.files.length, 1)
  })

  test('an unknown schemaVersion is refused', () => {
    const result = schema.validateInstanceCode(document({ schemaVersion: 2 }))
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), /schemaVersion 2/)
  })

  test('a foreign document is refused', () => {
    const result = schema.validateInstanceCode(document({ kind: 'curseforge-manifest' }))
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), /not an Unknow Launcher instance code/)
  })

  test('an unknown loader and a missing version are refused', () => {
    const missing = schema.validateInstanceCode(document({ mcVersion: '' }))
    assert.equal(missing.ok, false)
    const loader = schema.validateInstanceCode(document({ loader: 'rift' }))
    assert.equal(loader.ok, false)
    assert.match(loader.errors.join(' '), /unknown mod loader/)
  })

  test('too many mods are refused', () => {
    const mods = Array.from({ length: schema.MAX_CODE_MODS + 1 }, (_, index) => ({
      provider: 'modrinth',
      projectId: `project-${index}`,
      fileId: `file-${index}`
    }))
    const result = schema.validateInstanceCode(document({ mods }))
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), /the limit is 600/)
  })

  test('an entry without a provider or a file is skipped, not accepted', () => {
    const result = schema.validateInstanceCode(
      document({ mods: [{ provider: 'modrinth', projectId: 'only-project' }] })
    )
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), /missing its provider, project or file/)
  })

  test('unsafe embedded paths are refused', () => {
    for (const bad of [
      '../escape.json',
      'C:/Windows/win.ini',
      '/etc/passwd',
      'config/../../x',
      'CON.txt'
    ]) {
      const result = schema.validateInstanceCode(document({ files: [{ path: bad, text: '{}' }] }))
      assert.equal(result.ok, false, `${bad} should be refused`)
    }
    assert.equal(schema.safeCodePath('config/nested/file.toml'), 'config/nested/file.toml')
    assert.equal(schema.safeCodePath('config\\windows\\file.toml'), 'config/windows/file.toml')
  })

  test('the embedded file budget is enforced', () => {
    const big = 'x'.repeat(schema.MAX_CODE_FILE_BYTES + 1)
    const result = schema.validateInstanceCode(
      document({ files: [{ path: 'config/big.json', text: big }] })
    )
    assert.equal(result.ok, false)
    assert.match(result.errors.join(' '), /larger than 200 KB/)
  })

  test('names lose control characters and are truncated', () => {
    const result = schema.validateInstanceCode(document({ name: `A\u0000B ${'c'.repeat(200)}` }))
    assert.equal(result.ok, true)
    assert.equal(result.code.name.length, schema.MAX_CODE_NAME_CHARS)
    assert.equal(result.code.name.includes('\u0000'), false)
  })

  test('tokens are redacted before they reach a log', () => {
    const token = `ghp_${'A'.repeat(36)}`
    const line = schema.redactSecrets(`Authorization: ${token}`)
    assert.equal(line.includes(token), false)
    assert.match(line, /ghp_\[redacted\]/)
  })
})

describe('long code', () => {
  test('encode and decode round-trip', () => {
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document()).code)
    assert.ok(encoded.startsWith(schema.LONG_CODE_PREFIX))
    const decoded = codec.decodeInstanceCode(encoded)
    assert.equal(decoded.name, 'Fabric Adventure')
    assert.equal(decoded.mcVersion, '1.21.1')
    assert.equal(decoded.mods.length, 2)
    assert.equal(decoded.files[0].text, '{"enabled":true}')
  })

  test('whitespace from a chat message does not break the code', () => {
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document()).code)
    const wrapped = encoded.replace(/(.{40})/g, '$1\n')
    assert.equal(codec.decodeInstanceCode(wrapped).name, 'Fabric Adventure')
  })

  test('a code without the UNK1- prefix is refused', () => {
    assert.throws(() => codec.decodeInstanceCode('hello'), /Long codes start with UNK1-/)
  })

  test('a damaged payload is refused', () => {
    assert.throws(
      () => codec.decodeInstanceCode(`${schema.LONG_CODE_PREFIX}not-base64!`),
      /damaged/
    )
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document()).code)
    const cut = `${encoded.slice(0, 20)}${encoded.slice(24)}`
    assert.throws(() => codec.decodeInstanceCode(cut), /damaged/)
  })

  test('an enormous code is refused before it is decompressed', () => {
    const huge = schema.LONG_CODE_PREFIX + 'A'.repeat(schema.MAX_LONG_CODE_CHARS)
    assert.throws(() => codec.decodeInstanceCode(huge), /the limit is 100000/)
  })

  test('a decoded document with a foreign kind is refused', () => {
    const zlib = require('node:zlib')
    const payload = zlib
      .gzipSync(Buffer.from(JSON.stringify(document({ kind: 'other' }))))
      .toString('base64url')
    assert.throws(
      () => codec.decodeInstanceCode(schema.LONG_CODE_PREFIX + payload),
      /not an Unknow/
    )
  })
})

describe('share code', () => {
  test('nine characters: six for the host and three for the pack', () => {
    const code = schema.encodeShareCode('0lkk7q', 'k7q')
    assert.equal(code, '0LKK7QK7Q')
    assert.equal(code.length, 9)
    assert.equal(schema.SHARE_CODE_LENGTH, 9)
    assert.deepEqual(schema.decodeShortCode(code), { host: 'share', id: '0lkk7q', token: 'K7Q' })
  })

  test('a share code survives lower case, spaces and dashes', () => {
    assert.deepEqual(schema.decodeShortCode(' 0lkk-7qk-7q '), {
      host: 'share',
      id: '0lkk7q',
      token: 'K7Q'
    })
  })

  test('a code that only carries the id still reads', () => {
    assert.deepEqual(schema.decodeShortCode('UNK-0LKK7Q'), { host: 'share', id: '0lkk7q' })
    assert.deepEqual(schema.decodeShortCode('tfcyl2'), { host: 'share', id: 'tfcyl2' })
  })

  test('the letters UNK belong to a nine-character code, not to a prefix', () => {
    assert.deepEqual(schema.decodeShortCode('UNK4X2PQ9'), {
      host: 'share',
      id: 'unk4x2',
      token: 'PQ9'
    })
  })

  test('a host id must be six letters or digits and the token three', () => {
    assert.throws(() => schema.encodeShareCode('short', 'K7Q'))
    assert.throws(() => schema.encodeShareCode('0lkk7q', 'K7'))
    assert.equal(schema.decodeShortCode('0LKK7'), null)
    assert.equal(schema.decodeShortCode('PLK'), null)
  })

  test('every new code carries three random letters or digits', () => {
    const tokens = new Set()
    for (let index = 0; index < 40; index++) {
      const token = schema.newShareToken()
      assert.match(token, /^[0-9A-Z]{3}$/)
      tokens.add(token)
    }
    assert.ok(tokens.size > 20, `expected varied tokens, got ${tokens.size}`)
  })

  test('a legacy gist code still decodes as a GitHub target', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const short = schema.encodeShortCode(id)
    assert.equal(short.length, 26)
    assert.deepEqual(schema.decodeShortCode(short), { host: 'github', id })
  })

  test('legacy codes still accept the Crockford look-alikes', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    const short = schema.encodeShortCode(id)
    const typed = `unk-${short.toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i')}`
    assert.deepEqual(schema.decodeShortCode(typed), { host: 'github', id })
  })

  test('it is shown exactly as it was printed', () => {
    const short = schema.encodeShareCode('0lkk7q', 'K7Q')
    assert.equal(schema.formatShortCode(short), '0LKK7QK7Q')
    assert.equal(schema.formatShortCode('0lkk7qk7q'), '0LKK7QK7Q')
  })

  test('a long code is never mistaken for a short one', () => {
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document()).code)
    assert.equal(schema.decodeShortCode(encoded), null)
  })
})

describe('export metadata', () => {
  test('a code names the kind of content it carries', () => {
    const result = schema.validateInstanceCode(
      document({
        mods: [
          { provider: 'modrinth', projectId: 'packs', fileId: 'one', type: 'resourcepack' },
          { provider: 'modrinth', projectId: 'shaders', fileId: 'two', type: 'shader' },
          { provider: 'modrinth', projectId: 'data', fileId: 'three', type: 'datapack' },
          { provider: 'modrinth', projectId: 'mods', fileId: 'four' }
        ]
      })
    )
    assert.equal(result.ok, true)
    assert.equal(result.code.mods[0].type, 'resourcepack')
    assert.equal(result.code.mods[1].type, 'shader')
    assert.equal(result.code.mods[2].type, 'datapack')
    assert.equal(result.code.mods[3].type, undefined)
  })

  test('an unknown content type is read as a mod', () => {
    const result = schema.validateInstanceCode(
      document({ mods: [{ provider: 'curseforge', projectId: '1', fileId: '2', type: 'world' }] })
    )
    assert.equal(result.ok, true)
    assert.equal(result.code.mods[0].type, undefined)
  })

  test('the package name, version and RAM survive the round-trip', () => {
    const pack = { name: 'Friends pack', version: '2.4.1', ramMb: 6144 }
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document({ pack })).code)
    assert.deepEqual(codec.decodeInstanceCode(encoded).pack, pack)
  })

  test('an impossible RAM value is dropped and the version stays', () => {
    const result = schema.validateInstanceCode(document({ pack: { version: '1.0.0', ramMb: 99 } }))
    assert.equal(result.ok, true)
    assert.equal(result.code.pack.ramMb, undefined)
    assert.equal(result.code.pack.version, '1.0.0')
  })

  test('a code without pack metadata still validates', () => {
    const result = schema.validateInstanceCode(document())
    assert.equal(result.ok, true)
    assert.equal(result.code.pack, undefined)
    assert.equal(result.code.mods[0].type, undefined)
  })

  test('an expiry date is kept and detected', () => {
    const result = schema.validateInstanceCode(document({ expiresAt: 1_700_000_000_000 }))
    assert.equal(result.ok, true)
    assert.equal(result.code.expiresAt, 1_700_000_000_000)
    assert.equal(schema.codeExpired(result.code, 1_600_000_000_000), false)
    assert.equal(schema.codeExpired(result.code, 1_700_000_000_001), true)
  })

  test('a code without an expiry never expires', () => {
    const result = schema.validateInstanceCode(document())
    assert.equal(result.code.expiresAt, undefined)
    assert.equal(schema.codeExpired(result.code, Date.now() + 10 * 365 * 86_400_000), false)
  })

  test('a share code is shown as the nine characters that were printed', () => {
    const grouped = schema.groupCode(schema.encodeShareCode('0lkk7q', 'K7Q'))
    assert.equal(grouped, '0LKK7QK7Q')
    assert.equal(schema.groupCode('0lkk-7qk-7q'), '0LKK7QK7Q')
  })

  test('the three characters of the code travel inside the document', () => {
    const result = schema.validateInstanceCode(document({ shareToken: 'k7q' }))
    assert.equal(result.ok, true)
    assert.equal(result.code.shareToken, 'K7Q')
    const encoded = codec.encodeInstanceCode(result.code)
    assert.equal(codec.decodeInstanceCode(encoded).shareToken, 'K7Q')
    // A document without a valid token keeps none, so old codes still validate.
    assert.equal(
      schema.validateInstanceCode(document({ shareToken: 'too-long' })).code.shareToken,
      undefined
    )
    assert.equal(schema.validateInstanceCode(document()).code.shareToken, undefined)
  })

  test('a long code is never grouped', () => {
    const encoded = codec.encodeInstanceCode(schema.validateInstanceCode(document()).code)
    assert.equal(schema.groupCode(encoded), encoded)
  })
})

describe('export surface', () => {
  const read = (file) => fs.readFileSync(path.join(root, 'src/renderer/src', file), 'utf-8')

  test('the export dialog offers no direct or share link', () => {
    const dialog = read('components/ExportInstanceModal.tsx')
    assert.equal(/direct link|share link/i.test(dialog), false)
  })

  test('the export dialog no longer asks for an account', () => {
    const dialog = read('components/ExportInstanceModal.tsx')
    for (const tag of ['Long code · works offline', 'Short code · GitHub', 'Connect GitHub']) {
      assert.equal(dialog.includes(tag), false, `${tag} should be gone`)
    }
    assert.equal(/GitHub|gist/i.test(dialog), false)
    assert.match(dialog, /no account/i)
  })

  test('the import dialog reads a code without an account', () => {
    const dialog = read('components/ImportInstanceModal.tsx')
    assert.equal(/GitHub|GithubConnect|gist/i.test(dialog), false)
    assert.equal(/requiresGithub/.test(dialog), false)
  })
})

describe('human file errors', () => {
  test('a missing path asks for a fresh scan', () => {
    assert.match(
      storageModel.humanFileError(
        Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
      ),
      /no longer there/
    )
  })

  test('a locked file names the program in the way of the change', () => {
    assert.match(
      storageModel.humanFileError(Object.assign(new Error('EBUSY: locked'), { code: 'EBUSY' })),
      /still in use/
    )
  })

  test('a raw Node message never reaches the user', () => {
    assert.equal(
      storageModel.humanFileError(new Error('EPERM: operation not permitted, rmdir')),
      'Windows could not complete the operation.'
    )
  })
})

describe('archive safety', () => {
  const outside = (name) => path.join(work, 'escape-target', name)

  function hostileZip(name) {
    const file = path.join(work, `${name}.zip`)
    const zip = new AdmZip()
    zip.addFile('aa/escape.txt', Buffer.from('nope'))
    zip.writeZip(file)
    // Rewrite the stored entry names in place, so the archive really carries
    // a `../` path like a crafted download would.
    const bytes = fs.readFileSync(file)
    const needle = Buffer.from('aa/escape.txt')
    const evil = Buffer.from('../escape.txt')
    let patched = 0
    for (let at = bytes.indexOf(needle); at >= 0; at = bytes.indexOf(needle, at + 1)) {
      evil.copy(bytes, at)
      patched += 1
    }
    fs.writeFileSync(file, bytes)
    assert.ok(patched > 0, 'the hostile entry name was not written')
    return file
  }

  test('a normal archive extracts inside its folder', () => {
    const file = path.join(work, 'normal.zip')
    const zip = new AdmZip()
    zip.addFile('manifest.json', Buffer.from('{}'))
    zip.addFile('overrides/config/mod.toml', Buffer.from('enabled = true'))
    zip.writeZip(file)
    const target = path.join(work, 'normal-out')
    const result = safeZip.extractArchive(file, target)
    assert.equal(result.files, 2)
    assert.equal(
      fs.readFileSync(path.join(target, 'overrides/config/mod.toml'), 'utf-8'),
      'enabled = true'
    )
  })

  test('a ../ entry is refused and writes nothing outside', () => {
    const file = hostileZip('traversal')
    const target = path.join(work, 'escape-target', 'inside')
    assert.throws(() => safeZip.extractArchive(file, target), /unsafe path/)
    assert.equal(fs.existsSync(outside('escape.txt')), false)
  })

  test('a reserved Windows name is refused', () => {
    const zip = new AdmZip()
    zip.addFile('CON.txt', Buffer.from('nope'))
    const file = path.join(work, 'reserved.zip')
    zip.writeZip(file)
    assert.throws(
      () => safeZip.extractArchive(file, path.join(work, 'reserved-out')),
      /unsafe path/
    )
  })

  test('a corrupt archive is refused with a readable error', () => {
    const file = path.join(work, 'corrupt.zip')
    fs.writeFileSync(file, 'not a zip at all')
    assert.throws(
      () => safeZip.extractArchive(file, path.join(work, 'corrupt-out')),
      /could not be opened/
    )
  })

  test('an entry over the size limit is refused', () => {
    const zip = new AdmZip()
    zip.addFile('big.bin', Buffer.alloc(4096))
    const file = path.join(work, 'big.zip')
    zip.writeZip(file)
    assert.throws(
      () => safeZip.extractArchive(file, path.join(work, 'big-out'), { entryBytes: 1024 }),
      /larger than/
    )
  })

  test('entries that differ only by letter case are refused', () => {
    const zip = new AdmZip()
    zip.addFile('mods/a.jar', Buffer.from('first'))
    zip.addFile('Mods/a.jar', Buffer.from('second'))
    const file = path.join(work, 'case.zip')
    zip.writeZip(file)
    const target = path.join(work, 'case-out')
    assert.throws(() => safeZip.extractArchive(file, target), /twice/)
    assert.equal(fs.existsSync(path.join(target, 'mods', 'a.jar')), false)
  })

  test('a duplicated entry is refused instead of overwritten', () => {
    // AdmZip folds a repeated addFile into one entry, so the duplicate is
    // written the way a crafted download carries it: two stored names.
    const file = path.join(work, 'duplicate.zip')
    const zip = new AdmZip()
    zip.addFile('mods/a.jar', Buffer.from('one'))
    zip.addFile('mods/b.jar', Buffer.from('two'))
    zip.writeZip(file)
    const bytes = fs.readFileSync(file)
    const needle = Buffer.from('mods/b.jar')
    const twin = Buffer.from('mods/a.jar')
    for (let at = bytes.indexOf(needle); at >= 0; at = bytes.indexOf(needle, at + 1)) {
      twin.copy(bytes, at)
    }
    fs.writeFileSync(file, bytes)
    const target = path.join(work, 'duplicate-out')
    assert.throws(() => safeZip.extractArchive(file, target), /twice/)
    assert.equal(fs.existsSync(path.join(target, 'mods', 'a.jar')), false)
  })

  test('too many entries are refused before extraction', () => {
    const zip = new AdmZip()
    for (let index = 0; index < 6; index++) zip.addFile(`file-${index}.txt`, Buffer.from('x'))
    const file = path.join(work, 'many.zip')
    zip.writeZip(file)
    assert.throws(
      () => safeZip.extractArchive(file, path.join(work, 'many-out'), { entries: 3 }),
      /limit is 3/
    )
  })
})
