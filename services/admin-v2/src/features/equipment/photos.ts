import { useEffect, useRef } from 'react'

import { uploadFile } from './api'

export interface PickedPhoto {
  key: string
  file: File
  preview: string
}

/** uploads picked photos one by one → their file ids */
export async function uploadPhotos(photos: PickedPhoto[]) {
  const ids: string[] = []
  for (const p of photos) ids.push((await uploadFile(p.file)).id)
  return ids
}

/** Revokes the previews of picked photos when the dialog goes away. */
export function useRevokeOnUnmount(photos: PickedPhoto[]) {
  const ref = useRef(photos)
  useEffect(() => {
    ref.current = photos
  })
  useEffect(() => () => ref.current.forEach((p) => URL.revokeObjectURL(p.preview)), [])
}
