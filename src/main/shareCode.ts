import {
  encodeShareCode,
  newShareToken,
  validateInstanceCode,
  type InstanceCode
} from '../shared/instanceCode'
import { mainLog } from './logger'

/**
 * Anonymous short codes.
 *
 * The code never names an account: the pack document is uploaded as one small
 * JSON file to Catbox, which hands back a six-character id and keeps the file
 * without an account or an API key. Reading a code is one GET. Nothing about
 * the uploader (account, token, path) is part of the document, and the code
 * carries only mods and configs.
 *
 * The host id is six characters and the host makes it up, so the last three
 * characters of the nine-character code are ours and travel inside the
 * document: the code proves itself, and a mistyped last three characters are
 * refused instead of showing another pack that happens to live at that id.
 *
 * Catbox is a public host: anyone who knows the id can read the document. The
 * id is random and never listed, but it is not a secret safe, so the dialog
 * says so. When the host is unreachable the exporter falls back to the long
 * code, which needs neither a host nor an account.
 */

const UPLOAD_URL = 'https://catbox.moe/user/api.php'
const FILE_BASE = 'https://files.catbox.moe'
const FILE_NAME = 'unknow-instance.json'
/** A throttled host answers 200 with an empty body; a short retry gets the id. */
const UPLOAD_ATTEMPTS = 3
const UPLOAD_RETRY_MS = 2_500
const MAX_BYTES = 8 * 1024 * 1024
const USER_AGENT =
  'UnknowLauncher (Minecraft launcher; +https://github.com/friendlyssmp-blip/Unknow-Launcher)'

function fileNameOf(url: string): string | null {
  try {
    return new URL(url).pathname.replace(/^\//, '')
  } catch {
    return null
  }
}

/** Uploads the document and returns the nine-character code for it. */
export async function createShareCode(code: InstanceCode): Promise<string> {
  const token = newShareToken()
  const payload = JSON.stringify({ ...code, shareToken: token })
  if (Buffer.byteLength(payload, 'utf8') > MAX_BYTES) {
    throw new Error('This pack is too large to share as a code.')
  }
  let answer = ''
  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt++) {
    const form = new FormData()
    form.append('reqtype', 'fileupload')
    form.append('fileToUpload', new Blob([payload], { type: 'application/json' }), FILE_NAME)
    let response: Response
    try {
      response = await fetch(UPLOAD_URL, {
        method: 'POST',
        body: form,
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(30_000)
      })
    } catch (error) {
      throw new Error(
        `The share host could not be reached: ${error instanceof Error ? error.message : 'network error'}`
      )
    }
    answer = (await response.text()).trim()
    if (response.ok && answer.startsWith(`${FILE_BASE}/`)) break
    if (response.ok && !answer && attempt < UPLOAD_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, UPLOAD_RETRY_MS))
      continue
    }
    throw new Error(`The share host refused the code (${response.status}).`)
  }
  const name = fileNameOf(answer)
  const id = name?.replace(/\.json$/i, '') ?? ''
  if (!/^[a-z0-9]{6}$/i.test(id)) throw new Error('The share host returned an unexpected id.')
  mainLog.info(`Shared a code for ${code.name} (${Buffer.byteLength(payload, 'utf8')} bytes)`)
  return encodeShareCode(id, token)
}

/** Downloads the document behind a share code and validates it completely. */
export async function readShareCode(target: {
  id: string
  token?: string
}): Promise<InstanceCode> {
  const { id } = target
  if (!/^[a-z0-9]{6}$/i.test(id)) throw new Error('This code is not valid.')
  let response: Response
  try {
    response = await fetch(`${FILE_BASE}/${id.toLowerCase()}.json`, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(20_000)
    })
  } catch {
    throw new Error('The code could not be read. Check your connection and try again.')
  }
  if (response.status === 404) {
    throw new Error(
      target.token
        ? 'No pack was found for this code. Check all nine characters.'
        : 'This code no longer exists. Ask for a new one.'
    )
  }
  if (!response.ok) {
    throw new Error(`The share host answered ${response.status}. Try again in a moment.`)
  }
  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
    throw new Error('This code is larger than a launcher instance code should be.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('The code data is damaged.')
  }
  const validation = validateInstanceCode(parsed)
  if (!validation.ok) throw new Error(validation.errors.join(' '))
  // Nine characters were typed: the document must be the one they were printed
  // with, or a typo in the last three would quietly load another pack.
  if (target.token && validation.code.shareToken !== target.token.toUpperCase()) {
    throw new Error('That code does not match this pack. Check the last three characters.')
  }
  return validation.code
}
