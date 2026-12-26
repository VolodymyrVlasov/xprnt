/** Font files of the editor: all four have Cyrillic and the OFL licence, which allows printing for sale. */
import '@fontsource-variable/montserrat'
import '@fontsource-variable/oswald'
import '@fontsource/lobster'

import type { DesignFont } from './types'

const SAMPLE = 'Їжак Agqр 123'
/** letters are measured on a canvas, so the files must be there before the first drawing */
export const loadFonts = (fonts: DesignFont[]) => Promise.all(fonts.map((f) => document.fonts.load(`${f.weight} 100px "${f.family}"`, SAMPLE).catch(() => [])))
