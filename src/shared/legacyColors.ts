/**
 * Colours that older builds wrote into groups.json.
 *
 * These values are only ever read: a saved group is shown in the closest blue
 * from the current palette, and the next save writes the new value. Nothing
 * here paints anything, which is why the palette test allows this file and no
 * other to mention the old violets.
 */

const LEGACY_GROUP_COLORS: Record<string, string> = {
  '#8b5cf6': '#4C7DFF',
  '#a78bfa': '#7FA2FF',
  '#7c3aed': '#3560E0',
  '#d946ef': '#6C7BFF',
  '#ec4899': '#A9C4FF',
  '#c084fc': '#A9C4FF',
  '#6366f1': '#3E8EF7'
}

/** Maps a stored group colour to the current palette. */
export function modernGroupColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback
  return LEGACY_GROUP_COLORS[color.toLowerCase()] ?? color
}
