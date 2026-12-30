/**
 * Opened by the address of a computer in the office (http://192.168…) the browser hides what it keeps for https and
 * «localhost»: ids of new rows and the clipboard. Both are given back here; import it before everything else.
 */
function randomUUID() {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-') as ReturnType<Crypto['randomUUID']>
}

async function writeText(text: string) {
  const put = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', text)
    e.preventDefault()
    // a field with a focus must not add its own copy
    e.stopImmediatePropagation()
  }
  document.addEventListener('copy', put, true)
  try {
    if (!document.execCommand('copy')) throw new Error('Copying is not allowed')
  } finally {
    document.removeEventListener('copy', put, true)
  }
}

export function fillInsecure() {
  if (!crypto.randomUUID) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID, configurable: true })
  if (!navigator.clipboard) Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
}

fillInsecure()
