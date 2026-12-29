/** Copies a text that the server is still preparing. Safari allows it only when the promise is given at the click. */
export async function copyLater(text: Promise<string>): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })])
      return true
    }
  } catch {
    // no permission, or a browser that takes only ready texts
  }
  const ready = await text
  try {
    await navigator.clipboard.writeText(ready)
    return true
  } catch {
    // http without «localhost» has no clipboard at all
    return false
  }
}
