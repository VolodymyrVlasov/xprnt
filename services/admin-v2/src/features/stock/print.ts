/** Prints a table of «Склад»: the list of balances, the form of a count. MOCK of the PDF: the backend will make the file. */
export interface PrintColumn {
  label: string
  right?: boolean
  /** empty cell to write in by hand */
  blank?: boolean
}
const CSS = `@page{size:A4;margin:12mm}body{font:11px Inter,Arial,sans-serif;color:#000;margin:0}h1{font-size:16px;margin:0 0 2px}p{margin:0 0 10px;color:#555}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:4px 6px;text-align:left}th{font-weight:600}.r{text-align:right;white-space:nowrap}.b{width:90px}thead{display:table-header-group}tr{break-inside:avoid}`

export function printTable(title: string, note: string, cols: PrintColumn[], rows: string[][]) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.setAttribute('aria-hidden', 'true')
  frame.srcdoc = `<!doctype html><html lang="uk"><meta charset="utf-8"><title></title><style>${CSS}</style><body></body></html>`
  frame.onload = () => {
    const w = frame.contentWindow!
    const d = w.document
    const put = (parent: Element, tag: string, text = '', cls = '') => {
      const e = d.createElement(tag)
      e.textContent = text
      if (cls) e.className = cls
      return parent.appendChild(e)
    }
    d.title = title
    put(d.body, 'h1', title)
    put(d.body, 'p', note)
    const table = put(d.body, 'table')
    const cls = (c: PrintColumn) => [c.right && 'r', c.blank && 'b'].filter(Boolean).join(' ')
    const head = put(put(table, 'thead'), 'tr')
    for (const c of cols) put(head, 'th', c.label, cls(c))
    const body = put(table, 'tbody')
    for (const r of rows) {
      const tr = put(body, 'tr')
      cols.forEach((c, i) => put(tr, 'td', r[i] ?? '', cls(c)))
    }
    w.onafterprint = () => frame.remove()
    w.focus()
    w.print()
  }
  document.body.append(frame)
}
