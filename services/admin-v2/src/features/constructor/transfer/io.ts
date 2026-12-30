/** The browser and the server side of the export and import of calculators. */
import { ApiError } from '@/lib/api'

import { createProduct, fetchProduct, fetchSources, uploadProductImage } from '../api'

import { buildFile, type CalcFile, fileName } from './model'
import type { ProductBody } from './refs'

async function photoOf(url: string | null, name: string): Promise<CalcFile['photo']> {
  if (!url) return null
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    const data = await new Promise<string>((done, fail) => {
      const r = new FileReader()
      r.onload = () => done(String(r.result).split(',')[1] ?? '')
      r.onerror = () => fail(r.error)
      r.readAsDataURL(blob)
    })
    return { name, type: blob.type, data }
  } catch {
    return null
  }
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** one file per product; returns the names of those whose photo did not get into the file */
export async function exportProducts(ids: string[]): Promise<string[]> {
  const noPhoto: string[] = []
  for (const id of ids) {
    const [p, src] = await Promise.all([fetchProduct(id), fetchSources(id)])
    const photo = await photoOf(p.imageUrl, p.name)
    if (p.imageUrl && !photo) noPhoto.push(p.name)
    save(fileName(p.name), JSON.stringify(buildFile(p, src, photo), null, 1))
  }
  return noPhoto
}

/** a new draft; a taken name gets a number. Returns the name it was saved with */
export async function importProduct(file: CalcFile, product: ProductBody): Promise<string> {
  let imageId: string | null = null
  if (file.photo) {
    const bytes = Uint8Array.from(atob(file.photo.data), (c) => c.charCodeAt(0))
    imageId = (await uploadProductImage(new File([bytes], file.photo.name, { type: file.photo.type }))).id
  }
  for (let n = 1; ; n++) {
    const name = n === 1 ? product.name : `${product.name} (${n})`
    try {
      await createProduct({ ...product, name, imageId, status: 'draft' })
      return name
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409) || n >= 20) throw e
    }
  }
}

