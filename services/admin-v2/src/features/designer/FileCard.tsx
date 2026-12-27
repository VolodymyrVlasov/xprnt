import { Check, CircleAlert, LoaderCircle, TriangleAlert, Upload, X } from 'lucide-react'

import { fileSize } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'

import { IconButton } from './fields'
import { dpiOf, shrinkToDpi } from './model/objects'
import type { FrameObject } from './types'

/** Pd-Admin-Shirt-File, -Low: the layout of a side with its preflight and the resolution in the size of the print */
export function FileCard({ o, minDpi, lowDpi, uploading, onReplace, onRemove, onShrink }: { o: FrameObject; minDpi: number; lowDpi: number; uploading: boolean; onReplace: () => void; onRemove: () => void; /** absent — the size is given by the product */ onShrink?: () => void }) {
  const f = o.file!
  const dpi = dpiOf(o)
  const low = dpi !== null && dpi < minDpi
  const good = low ? shrinkToDpi(o, minDpi) : null
  const p = f.preflight
  return (
    <div className="flex flex-none flex-col items-start gap-1 rounded-md border pt-1.5 pr-1.5 pb-2.5 pl-3 text-[13px]">
      <div className="flex w-full items-center">
        <span className="min-w-0 flex-1 truncate text-sm" title={f.name}>
          {f.name}
        </span>
        <IconButton label="Замінити файл" className="size-8" disabled={uploading} onClick={onReplace}>
          {uploading ? <LoaderCircle className="animate-spin" /> : <Upload />}
        </IconButton>
        <IconButton label="Прибрати файл" className="size-8" onClick={onRemove}>
          <X />
        </IconButton>
      </div>
      <span className="num text-xs text-muted-foreground">
        {f.name.split('.').pop()?.toUpperCase()} · {fileSize(f.size)} · {dpi === null ? 'вектор' : `${dpi} dpi`}
      </span>
      {!p ? (
        uploading && (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <LoaderCircle className="size-3.5 animate-spin" />
            Префлайт виконується…
          </span>
        )
      ) : p.ok ? (
        (!low || !onShrink) && (
          <span className="flex items-center gap-1.5 font-medium text-success">
            <Check className="size-3.5" />
            Префлайт пройдено
            <button type="button" className="ml-1 cursor-pointer border-none bg-transparent p-0 font-normal text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
              Звіт ›
            </button>
          </span>
        )
      ) : (
        <span className="flex items-center gap-1.5 font-medium text-destructive">
          <CircleAlert className="size-3.5" />
          {p.warnings.join('; ')}
        </span>
      )}
      {good && (
        <>
          <span className="num flex items-center gap-1.5">
            <TriangleAlert className="size-3.5 text-warning" />
            {dpi! < lowDpi ? 'Низька' : 'Середня'} якість: {dpi} dpi
          </span>
          {onShrink && <button type="button" className="num cursor-pointer border-none bg-transparent p-0 font-medium text-primary" onClick={onShrink}>
            Зменшити до {Math.round(good.w)} × {Math.round(good.h)} мм
          </button>}
        </>
      )}
    </div>
  )
}
