/**
 * Nine-digit share codes.
 *
 * A code is exactly nine decimal digits: eight for the value and one Damm
 * check digit. It is kept as a string everywhere, so `012345678` keeps its
 * leading zero instead of becoming 12345678, and it is printed as
 * `123-456-789` for reading out loud.
 *
 * Damm catches every single-digit mistake and every adjacent transposition,
 * which is what a code typed from a screenshot needs. It is not a signature:
 * the lookup service is what decides whether a code exists.
 */

export const DIGITS_CODE_LENGTH = 9
export const DIGITS_BODY_LENGTH = 8
export const DIGITS_CODE_GROUP = 3

/** Positional table of the Damm algorithm (10 rows, 10 columns). */
const DAMM: readonly (readonly number[])[] = [
  [0, 3, 1, 7, 5, 9, 8, 6, 4, 2],
  [7, 0, 9, 2, 1, 5, 4, 8, 6, 3],
  [4, 2, 0, 6, 8, 7, 1, 3, 5, 9],
  [1, 7, 5, 0, 9, 8, 3, 4, 2, 6],
  [6, 1, 2, 3, 0, 4, 5, 9, 7, 8],
  [3, 6, 7, 4, 2, 0, 9, 5, 8, 1],
  [5, 8, 6, 9, 7, 2, 0, 1, 3, 4],
  [8, 9, 4, 5, 3, 6, 2, 0, 1, 7],
  [9, 4, 3, 8, 6, 1, 7, 2, 0, 5],
  [2, 5, 8, 1, 4, 3, 6, 7, 9, 0]
]

export type DigitsCodeProblem = 'empty' | 'too-short' | 'too-long' | 'non-digit' | 'checksum'

/** Every message a wrong code can produce, each one saying what to do next. */
export const DIGITS_CODE_MESSAGES: Record<DigitsCodeProblem, string> = {
  empty: 'Enter the nine digits of the code.',
  'too-short': 'The code has nine digits. Check for a digit that was not typed.',
  'too-long': 'The code has nine digits. Remove the extra characters.',
  'non-digit': 'Codes use digits only.',
  checksum: 'That code has a typo. Check the digits and try again.'
}

/** Digits as typed, without spaces, dashes or any other character. */
export function digitsOnly(input: string): string {
  return String(input ?? '').replace(/\D/g, '')
}

/** The code as it is shown: `123-456-789`, or the digits as typed meanwhile. */
export function formatDigitsCode(input: string): string {
  const digits = digitsOnly(input).slice(0, DIGITS_CODE_LENGTH)
  const groups: string[] = []
  for (let index = 0; index < digits.length; index += DIGITS_CODE_GROUP) {
    groups.push(digits.slice(index, index + DIGITS_CODE_GROUP))
  }
  return groups.join('-')
}

/** Check digit for the first eight digits, as a single decimal digit. */
export function dammCheckDigit(body: string): number {
  let interim = 0
  for (const char of digitsOnly(body)) {
    interim = DAMM[interim][Number(char)]
  }
  return interim
}

/** True when the nine digits carry a valid Damm check digit. */
export function dammValid(code: string): boolean {
  const digits = digitsOnly(code)
  if (digits.length !== DIGITS_CODE_LENGTH) return false
  let interim = 0
  for (const char of digits) interim = DAMM[interim][Number(char)]
  return interim === 0
}

/**
 * The single reason a code is refused, or null when it is well formed. The
 * caller shows the matching message, so "too short" never reads like "wrong
 * code".
 */
export function digitsCodeProblem(input: string): DigitsCodeProblem | null {
  const raw = String(input ?? '').trim()
  if (!raw) return 'empty'
  const stripped = raw.replace(/[\s-]/g, '')
  if (/[^0-9]/.test(stripped)) return 'non-digit'
  const digits = digitsOnly(raw)
  if (digits.length < DIGITS_CODE_LENGTH) return 'too-short'
  if (digits.length > DIGITS_CODE_LENGTH) return 'too-long'
  return dammValid(digits) ? null : 'checksum'
}

export function isValidDigitsCode(input: string): boolean {
  return digitsCodeProblem(input) === null
}

/** Uniform integer in `[min, max)` with no modulo bias. */
export type RandomInt = (min: number, max: number) => number

const webCryptoRandomInt: RandomInt = (min, max) => {
  const range = max - min
  if (!Number.isInteger(range) || range <= 0) throw new Error('randomInt needs a positive range.')
  const buffer = new Uint32Array(1)
  const limit = Math.floor(0x1_0000_0000 / range) * range
  do {
    globalThis.crypto.getRandomValues(buffer)
  } while (buffer[0] >= limit)
  return min + (buffer[0] % range)
}

/**
 * A fresh code: eight random digits zero-padded to eight places plus the Damm
 * check digit. `randomInt` defaults to a rejection-sampled Web Crypto source;
 * the main process passes `crypto.randomInt` so both stay cryptographic.
 */
export function generateDigitsCode(randomInt: RandomInt = webCryptoRandomInt): string {
  const value = randomInt(0, 100_000_000)
  if (!Number.isInteger(value) || value < 0 || value >= 100_000_000) {
    throw new Error('randomInt returned a value outside the code range.')
  }
  const body = String(value).padStart(DIGITS_BODY_LENGTH, '0')
  return body + String(dammCheckDigit(body))
}

/**
 * Generates until `isTaken` says the code is free. The value space is 10^8, so
 * a collision is rare; the bound keeps a broken store from looping forever.
 */
export async function generateUniqueDigitsCode(
  isTaken: (code: string) => boolean | Promise<boolean>,
  randomInt: RandomInt = webCryptoRandomInt,
  attempts = 50
): Promise<string> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const code = generateDigitsCode(randomInt)
    if (!(await isTaken(code))) return code
  }
  throw new Error('Could not find a free code. Try again in a moment.')
}
