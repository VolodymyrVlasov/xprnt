/** Built-in fonts of the editor: all four have Cyrillic and the OFL licence, which allows printing for sale. The others are uploaded in the settings. */
import '@fontsource-variable/montserrat'
import '@fontsource-variable/oswald'
import '@fontsource/lobster'

import type { DesignFont } from './types'

const SAMPLE = 'Їжак Agqр 123'
const added = new Set<string>()
/** letters are measured on a canvas, so the files must be there before the first drawing; fonts switched off are still in old designs */
export const loadFonts = (fonts: DesignFont[]) =>
  Promise.all(
    fonts.map(async (f) => {
      if (f.url && !added.has(f.id)) {
        added.add(f.id)
        const face = new FontFace(f.family, `url("${f.url}")`)
        document.fonts.add(face)
        await face.load().catch(() => added.delete(f.id))
      }
      return document.fonts.load(`${f.weight} 100px "${f.family}"`, SAMPLE).catch(() => [])
    }),
  )
