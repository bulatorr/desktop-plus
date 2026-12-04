import { OcticonSymbolVariant } from '.'

/**
 * SourceCraft (Яндекс) glyph. No official octicon exists; this is a simple
 * original filled mark on the standard 24x24 canvas.
 */
export const sourcecraft: OcticonSymbolVariant = {
  w: 24,
  h: 24,
  p: [
    // Stylized "S": top bar, middle bar, bottom bar with offset shoulders.
    'M7 5h10v3H10v3h7v3H7v3h10v3H7v-3h3v-3H7V8h3V8H7z' +
      'M5 5h14v3H5z' +
      'M5 16h14v3H5z',
  ],
  mult: 14 / 24,
}
