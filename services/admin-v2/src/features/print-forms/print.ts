import css from './sheets.css?raw'

import type { FormKind } from './types'
import type { LabelSize } from './model'

/** a contract or the offer: many pages of one sheet */
type PrintKind = FormKind | 'contract'
const PAGE: Record<Exclude<PrintKind, 'label' | 'receipt'>, string> = { contract: 'A4', invoice: 'A4', waybill: 'A4', reconciliation: 'A4', ttn: 'A4 landscape' }
const LABEL: Record<LabelSize, string> = { s: '60mm 40mm', q: '80mm 80mm' }

/** faces of the app: the printed page is a document of its own and knows nothing of them */
function fontFaces(): string {
  return [...document.styleSheets]
    .flatMap((s) => {
      try {
        return [...s.cssRules]
      } catch {
        return [] // a sheet of another origin
      }
    })
    .filter((r) => r instanceof CSSFontFaceRule && r.style.getPropertyValue('font-family').includes('Inter'))
    .map((r) => r.cssText)
    .join('\n')
}

/** the sheets as they are on the screen, without what is only for the screen; hidden documents of the set are printed too. An open place of a contract stays: without it the sentence would only look finished */
function pages(box: HTMLElement, form: PrintKind): string {
  return [...box.querySelectorAll('.pf-rs')]
    .map((x) => {
      const page = x.cloneNode(true) as HTMLElement
      if (form !== 'contract') for (const gap of page.querySelectorAll('.pf-gap')) gap.remove()
      return page.outerHTML
    })
    .join('')
}

const MM = 96 / 25.4

/** a roll: the page is as long as the receipt, 1 mm more keeps the last line on it */
const rollLength = (receipt: HTMLElement) => Math.ceil(receipt.offsetHeight / MM) + 1

interface Job {
  form: PrintKind
  size: LabelSize
  copies: number
  /** becomes the name of the file when it is saved as PDF */
  title: string
}

/**
 * Opens the print window of the browser with the sheets alone. The browser does not take the number of copies, so
 * they are repeated in the document. MOCK of the PDF: the backend will make the file itself.
 */
export function printSheets(box: HTMLElement, { form, size, copies, title }: Job) {
  const one = pages(box, form)
  const page = form === 'receipt' ? `58mm ${Math.max(...[...box.querySelectorAll<HTMLElement>('.rc')].map(rollLength))}mm` : form === 'label' ? LABEL[size] : PAGE[form]
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.setAttribute('aria-hidden', 'true')
  frame.srcdoc = `<!doctype html><html lang="uk"><meta charset="utf-8"><title></title><style>${fontFaces()}
:root{--font-sans:"Inter Variable",Inter,Arial,sans-serif}@page{size:${page};margin:0}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
${css}</style><body>${one.repeat(Math.max(1, copies))}</body></html>`
  frame.onload = () => {
    const w = frame.contentWindow!
    const own = document.title
    w.document.title = title
    w.onafterprint = () => {
      document.title = own
      frame.remove()
    }
    void w.document.fonts.ready.then(() => {
      // some browsers name the file after the page, not after the frame
      document.title = title
      w.focus()
      w.print()
    })
  }
  document.body.append(frame)
}
export { css as sheetsCss }
