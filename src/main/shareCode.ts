import { validateInstanceCode, type InstanceCode } from '../shared/instanceCode'
import { mainLog } from './logger'

/**
 * Anonymous short codes.
 *
 * The code never names an account: the pack document is uploaded as one small
 * JSON file to Catbox, which hands back a six-character id and keeps the file
 * without an account or an API key. The id is what the user shares; reading a
 * code is one GET. Nothing about the uploader (account, token, path) is part
 * of the document, and the code carries only mods and configs.
 *
 * Catbox is a public host: anyone who knows the id can read the document. The
 * id is random and never listed, but it is not a secret safe, so the dialog
 * says so. When the host is unreachable the exporter falls back to the long
 * code, which needs neither a host nor an account.
 */

const UPLOAD_URL = 'https://catbox.moe/user/api.php'
const FILE_BASE = 'https://files.catbox.moe'
const FILE_NAME = 'unknow-instance.json'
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

/** Uploads the document and returns the id the share code is built from. */
export async function createShareCode(code: InstanceCode): Promise<string> {
  const payload = JSON.stringify(code)
  if (Buffer.byteLength(payload, 'utf8') > MAX_BYTES) {
    throw new Error('This pack is too large to share as a code.')
  }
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
  const answer = (await response.text()).trim()
  if (!response.ok || !answer.startsWith(`${FILE_BASE}/`)) {
    throw new Error(`The share host refused the code (${response.status}).`)
  }
  const name = fileNameOf(answer)
  const id = name?.replace(/\.json$/i, '') ?? ''
  if (!/^[a-z0-9]{6}$/i.test(id)) throw new Error('The share host returned an unexpected id.')
  mainLog.info(`Shared a code for ${code.name} (${Buffer.byteLength(payload, 'utf8')} bytes)`)
  return id.toLowerCase()
}

/** Downloads the document behind a share id and validates it completely. */
export async function readShareCode(id: string): Promise<InstanceCode> {
  if (!/^[a-z0-9]{6}$/i.test(id)) throw new Error('This short code is not valid.')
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
    throw new Error('This code no longer exists. Ask for a new one.')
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
  return validation.code
}
