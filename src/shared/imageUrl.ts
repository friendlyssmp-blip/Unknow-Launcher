/**
 * Sizing rules for provider images, shared by the main-process icon service and
 * the renderer so a slot and its request cannot disagree.
 *
 * A logo is drawn at 34-96 px, so decoding the 400 px original in the renderer
 * wastes memory and makes a long list scroll-heavy. Every icon is therefore
 * served as a 128 px thumbnail (3x of the largest slot, for Windows display
 * scaling) and a wide card image as 512 px. Both live next to the original in
 * the disk cache, so a machine without internet keeps the exact same picture.
 */

/** Icons: list rows, cards, toasts and mod managers. */
export const ICON_WIDTH = 128
/** Wide images: Discover banners, gallery and screenshots. */
export const BANNER_WIDTH = 512

/** The protocol URL with the requested width, if any. */
export function withWidth(url: string | undefined, width?: number): string | undefined {
  if (!url || !width) return url
  return `${url}${url.includes('?') ? '&' : '?'}w=${width}`
}

/** The cache key behind an `unknow://img/<key>` URL, with or without a width. */
export function imgKey(url: string | undefined): string | null {
  if (!url) return null
  const match = /^unknow:\/\/img\/([0-9a-f]{24})(?:\?.*)?$/.exec(url)
  return match ? match[1] : null
}

/** The width a URL asks for, or 0 for the original file. */
export function imgWidth(url: string | undefined): number {
  if (!url) return 0
  const match = /[?&]w=(\d{1,4})/.exec(url)
  return match ? Number(match[1]) : 0
}

/**
 * The width a thumbnail is really produced at. Never upscales, never exceeds the
 * request, and rounds to 64 px steps so one picture has a couple of variants at
 * most instead of one file per slot size.
 */
export function thumbnailWidth(source: number, requested: number): number {
  if (!(source > 0) || !(requested > 0)) return 0
  if (source <= requested) return 0
  const step = Math.ceil(requested / 64) * 64
  return Math.min(step, requested, Math.ceil(source))
}
