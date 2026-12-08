/**
 * Nine-digit code suite: Damm, formatting, typed errors and generation.
 *
 *   npm test
 */
import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const esbuild = require('esbuild')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'unknow-digits-'))
const outfile = path.join(work, 'digitsCode.cjs')
esbuild.buildSync({
  entryPoints: [path.resolve('src/shared/digitsCode.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  outfile,
  logLevel: 'silent'
})
const code = require(outfile)

const body = '12345678'
const validCode = body + String(code.dammCheckDigit(body))
const wrongCode = body + String((code.dammCheckDigit(body) + 1) % 10)

/** Small deterministic PRNG so 100 000 codes run in a predictable way. */
function seeded(seed) {
  let state = seed >>> 0
  return (min, max) => {
    state = (state * 1664525 + 1013904223) >>> 0
    return min + (state % (max - min))
  }
}

after(() => fs.rmSync(work, { recursive: true, force: true }))

describe('Damm', () => {
  test('a check digit turns the interim value into zero', () => {
    for (const value of ['00000000', '12345678', '99999999', '48151623']) {
      const full = value + String(code.dammCheckDigit(value))
      assert.equal(code.dammValid(full), true, `${full} should be valid`)
    }
  })

  test('every single-digit substitution is refused', () => {
    assert.equal(code.dammValid(validCode), true)
    for (let position = 0; position < validCode.length; position++) {
      for (let digit = 0; digit <= 9; digit++) {
        if (String(digit) === validCode[position]) continue
        const broken = validCode.slice(0, position) + digit + validCode.slice(position + 1)
        assert.equal(code.dammValid(broken), false, `${broken} should be refused`)
      }
    }
  })

  test('every adjacent transposition is refused', () => {
    for (let position = 0; position < validCode.length - 1; position++) {
      const a = validCode[position]
      const b = validCode[position + 1]
      if (a === b) continue
      const swapped = validCode.slice(0, position) + b + a + validCode.slice(position + 2)
      assert.equal(code.dammValid(swapped), false, `${swapped} should be refused`)
    }
  })
})

describe('format', () => {
  test('nine digits are printed as 123-456-789', () => {
    assert.equal(code.formatDigitsCode('123456789'), '123-456-789')
    assert.equal(code.formatDigitsCode('123 456 789'), '123-456-789')
    assert.equal(code.formatDigitsCode('123-456-789'), '123-456-789')
  })

  test('a partial code keeps its groups while typing', () => {
    assert.equal(code.formatDigitsCode('12'), '12')
    assert.equal(code.formatDigitsCode('1234'), '123-4')
  })

  test('leading zeros survive, because a code is a string', () => {
    const padded = '00000000' + code.dammCheckDigit('00000000')
    assert.equal(code.digitsOnly(code.formatDigitsCode(padded)), padded)
    assert.equal(code.formatDigitsCode(padded).startsWith('000-000-00'), true)
  })
})

describe('errors', () => {
  test('each mistake has its own message', () => {
    const cases = [
      ['', 'empty'],
      ['12', 'too-short'],
      ['1234567890', 'too-long'],
      ['12345a789', 'non-digit'],
      [wrongCode, 'checksum']
    ]
    const messages = new Set()
    for (const [input, expected] of cases) {
      const problem = code.digitsCodeProblem(input)
      assert.equal(problem, expected, `${input || '(empty)'} should be ${expected}`)
      messages.add(code.DIGITS_CODE_MESSAGES[problem])
    }
    assert.equal(messages.size, cases.length, 'messages must be distinct')
  })

  test('a well-formed code has no problem and a malformed one is not "checksum"', () => {
    assert.equal(code.digitsCodeProblem(code.formatDigitsCode(validCode)), null)
    assert.equal(code.isValidDigitsCode(validCode), true)
    assert.notEqual(code.digitsCodeProblem('123'), 'checksum')
  })
})

describe('generation', () => {
  test('100 000 generated codes are all well formed and valid', () => {
    const randomInt = seeded(7)
    const seen = new Set()
    for (let index = 0; index < 100_000; index++) {
      const generated = code.generateDigitsCode(randomInt)
      assert.match(generated, /^[0-9]{9}$/)
      assert.equal(code.dammValid(generated), true)
      seen.add(generated)
    }
    // 10^8 values and 10^5 draws: a few collisions are expected, a broken
    // generator would collapse far below 100 000 distinct codes.
    assert.ok(seen.size > 99_950, `expected ~100 000 distinct codes, got ${seen.size}`)
  })

  test('the generator zero-pads and always validates', () => {
    const first = code.generateDigitsCode(() => 0)
    assert.equal(first, '000000000')
    assert.equal(code.dammValid(first), true)
    const high = code.generateDigitsCode(() => 99_999_999)
    assert.equal(high, '999999999')
    assert.equal(code.dammValid(high), true)
  })

  test('an out-of-range source is refused instead of producing a short code', () => {
    assert.throws(() => code.generateDigitsCode(() => 100_000_000), /outside the code range/)
  })

  test('unique generation skips a taken code and gives up in bounded time', async () => {
    const taken = code.generateDigitsCode(() => 1)
    const free = code.generateDigitsCode(() => 2)
    const sequence = [1, 2]
    const generated = await code.generateUniqueDigitsCode(
      (value) => value === taken,
      () => sequence.shift() ?? 3
    )
    assert.equal(generated, free)
    assert.equal(code.dammValid(generated), true)
    await assert.rejects(
      code.generateUniqueDigitsCode(() => true, () => 4, 3),
      /Could not find a free code/
    )
  })
})
