/**
 * Reading an image header without decoding the picture. Two questions are
 * answered here, both needed by the icon service:
 *
 * - which format a buffer really is (a ".png" URL can serve WebP), so the
 *   decoder is told the truth instead of guessing from the file name;
 * - whether it is animated, because an animated logo keeps its animation in
 *   every slot: turning a moving picture into a still frame would be a visible
 *   change, and a 34 px row is not the place to lose it.
 */

export type ImageFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'avif' | 'unknown'

/** Every format the icon service can hand to a decoder. */
export function imageFormat(buffer: Uint8Array): ImageFormat {
  if (buffer.length < 16) return 'unknown'
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png'
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'jpeg'
  const head = String.fromCharCode(buffer[0], buffer[1], buffer[2], buffer[3])
  if (head === 'GIF8') return 'gif'
  if (head === 'RIFF' && String.fromCharCode(buffer[8], buffer[9], buffer[10], buffer[11]) === 'WEBP') {
    return 'webp'
  }
  if (String.fromCharCode(buffer[4], buffer[5], buffer[6], buffer[7]) === 'ftyp') {
    const brand = String.fromCharCode(buffer[8], buffer[9], buffer[10], buffer[11])
    if (brand === 'avif' || brand === 'avis') return 'avif'
  }
  return 'unknown'
}

export function mimeFor(format: ImageFormat): string {
  switch (format) {
    case 'png':
      return 'image/png'
    case 'jpeg':
      return 'image/jpeg'
    case 'gif':
      return 'image/gif'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    default:
      return 'application/octet-stream'
  }
}

/**
 * A GIF with a Netscape loop block, or with more than one frame descriptor, is
 * animated. Anything else is a still picture that can be resized freely.
 */
function gifAnimated(buffer: Uint8Array): boolean {
  let frames = 0
  let index = 13
  // Logical screen descriptor, then an optional global colour table.
  const packed = buffer[10] ?? 0
  if (packed & 0x80) index += 3 * (1 << ((packed & 0x07) + 1))
  while (index < buffer.length && index < 1024 * 1024) {
    const marker = buffer[index]
    if (marker === 0x3b) break
    if (marker === 0x21) {
      const label = buffer[index + 1]
      // 0xFF application extension: the NETSCAPE2.0 block is the loop flag.
      if (label === 0xff && buffer[index + 3] === 0x4e && buffer[index + 4] === 0x45) return true
      index += 2
      while (index < buffer.length) {
        const size = buffer[index]
        index += 1
        if (!size) break
        index += size
      }
      continue
    }
    if (marker === 0x2c) {
      frames += 1
      if (frames > 1) return true
      const localPacked = buffer[index + 9] ?? 0
      index += 10
      if (localPacked & 0x80) index += 3 * (1 << ((localPacked & 0x07) + 1))
      index += 1 // LZW minimum code size
      while (index < buffer.length) {
        const size = buffer[index]
        index += 1
        if (!size) break
        index += size
      }
      continue
    }
    index += 1
  }
  return false
}

/** WebP stores the ANIM flag in the first byte of the VP8X chunk. */
function webpAnimated(buffer: Uint8Array): boolean {
  if (buffer.length < 30) return false
  if (String.fromCharCode(buffer[12], buffer[13], buffer[14], buffer[15]) !== 'VP8X') return false
  return ((buffer[20] ?? 0) & 0x02) !== 0
}

/** True when decoding the first frame would drop motion the user can see. */
export function isAnimatedImage(buffer: Uint8Array): boolean {
  const format = imageFormat(buffer)
  if (format === 'gif') return gifAnimated(buffer)
  if (format === 'webp') return webpAnimated(buffer)
  return false
}
