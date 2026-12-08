import fs from 'node:fs'
import path from 'node:path'

/**
 * The only place the brand file names live. Every generator and every check
 * reads them from here, so renaming a source is one edit and never a hunt
 * through the code.
 */
export const BRAND_DIR = 'logos'
/** Transparent logo: everything inside the launcher. */
export const UI_LOGO = 'logo_transparent.png'
/** Midnight-background logo: the operating-system icon. */
export const APP_LOGO = 'logo_midnight_backround.png'

/** Pre-scaled versions the UI imports; height in pixels. */
export const UI_SIZES = [16, 24, 32, 48, 64, 128, 256]
/** Sizes inside the real .ico (Windows reads 24 and 256 too). */
export const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
/** Square app PNG used by the window, the tray and extraResources. */
export const APP_PNG_SIZE = 512
/** Safety margin around the logo on the app icon canvas. */
export const APP_SAFE_MARGIN = 0.1
/** Small breathing room around the UI mark after trimming transparency. */
export const UI_PADDING = 0.04

/**
 * Resolves a brand source and fails loudly when it is missing. A build with a
 * substituted icon is worse than a build that stops and says what is missing.
 */
export function brandSource(root, file) {
  const full = path.join(root, BRAND_DIR, file)
  if (!fs.existsSync(full)) {
    throw new Error(
      `Missing brand asset: ${BRAND_DIR}/${file}\n` +
        `Put the two source logos in ${BRAND_DIR}/ with exactly these names: ` +
        `${UI_LOGO} and ${APP_LOGO}.`
    )
  }
  return full
}
