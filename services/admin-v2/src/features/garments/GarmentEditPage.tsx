import { useQueryClient } from '@tanstack/react-query'
import { Check, CircleAlert, Copy, LoaderCircle, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useSources } from '@/features/constructor/api'
import { parseNum } from '@/features/constructor/editor/panels/num'
import { attributeValues, groupItems, type SourceIndex } from '@/features/constructor/model/sources'
import { MenuField } from '@/features/constructor/view/controls'
import { ApiError } from '@/lib/api'
import { REAL_LAYOUTS } from '@/lib/env'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { createGarment, deleteGarment, garmentKeys, saveGarment, useGarmentTemplates } from './api'
import { MeasuredShirt } from './MeasuredShirt'
import { MAIN_MARKS, MARK_LABEL, type MainMark, isPlaced, placeByHand, placedCount, placeFromFile } from './model/photo'
import { STANDARD_SHIRT } from './model/shirt'
import { addSize, BASE_SIZE, baseSize, type ColumnKey, columnsOf, FIT_LABEL, garmentShape, linkFromQuery, linkKeys, measureError, type MeasureColumn, NECK_LABEL, previewColors, rowError, shapeOf, SIZE_ATTRIBUTE, syncWithPhoto, templateError } from './model/template'
import { PhotoMarks } from './PhotoMarks'
import { SIDE_LABEL } from './PointsState'
import { preparePhoto } from './preparePhoto'
import { Shirt3D } from './Shirt3D'
import type { Fit, GarmentInput, GarmentPhoto, GarmentSize, GarmentTemplate, Neck, ShirtShape, ShirtSide } from './types'
import { has3d } from './viewer'

const LIST = '/catalog/constructor/garments'
type View = ShirtSide | 'solid'
/** the photo: fitted to the measurements, as it is, with its marks */
type PhotoMode = 'fit' | 'raw' | 'marks'

const toInput = ({ name, groupId, attributes, neck, fit, sizes, photos, points }: GarmentInput): GarmentInput => ({ name, groupId, attributes, neck, fit, sizes, ...(photos ? { photos } : {}), ...(points ? { points } : {}) })
/** groups whose items have sizes */
const garmentGroups = (ix: SourceIndex) => ix.src.groups.filter((g) => g.attributes.includes(SIZE_ATTRIBUTE))
const sizesOf = (ix: SourceIndex, groupId: string) => attributeValues(ix, [{ groupId, excludedItemIds: [] }], SIZE_ATTRIBUTE)

function blank(ix: SourceIndex, from: GarmentTemplate | undefined, search: URLSearchParams): GarmentInput {
  // a copy keeps the measurements; the model is chosen again, an item takes only one template
  if (from) return { ...structuredClone(toInput(from)), name: `${from.name} (копія)`, attributes: {} }
  const groups = garmentGroups(ix)
  const { neck, fit, ...m } = STANDARD_SHIRT
  const groupId = search.get('group') ?? ''
  const link = linkFromQuery(search, ix.groups.get(groupId), groupItems(ix, groupId)) ?? { groupId: groups.length === 1 ? groups[0].id : '', attributes: {} }
  return { name: '', ...link, neck, fit, sizes: [{ size: BASE_SIZE, ...m }] }
}

/** /catalog/constructor/garments/:id (and /new; ?from= — a copy, ?group=&Модель=&Стать= — for a model of the nomenclature) — Tpl-Shirt, Tpl-Shirt-3D */
export function GarmentEditPage() {
  const { id = 'new' } = useParams()
  const [search] = useSearchParams()
  const q = useGarmentTemplates()
  const sources = useSources(!REAL_LAYOUTS)
  const navigate = useNavigate()
  const from = search.get('from')
  if (q.isError || sources.isError || (q.data && id !== 'new' && !q.data.some((t) => t.id === id)))
    return (
      <section className="rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title={q.data && !sources.isError ? 'Лекало не знайдено' : 'Не вдалося завантажити лекало'}>
          <Button variant="outline" onClick={() => navigate(LIST)}>
            До переліку лекал
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data || !sources.ix)
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-[320px]" />
        <Skeleton className="h-[620px]" />
      </div>
    )
  const saved = q.data.find((t) => t.id === id)
  // ?side= — from the report of an import: the points of this side
  const side = search.get('side')
  return <Editor key={`${id}|${search}`} side={side === 'front' || side === 'back' ? side : null} id={saved ? id : null} initial={saved ? toInput(saved) : blank(sources.ix, q.data.find((t) => t.id === from), search)} ix={sources.ix} />
}

function Editor({ id, initial, side, ix }: { id: string | null; side: ShirtSide | null; initial: GarmentInput; ix: SourceIndex }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [base, setBase] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [size, setSize] = useState(() => baseSize(initial).size)
  const [active, setActive] = useState<ColumnKey>('width')
  const [view, setView] = useState<View>(side ?? 'front')
  const [mode, setMode] = useState<PhotoMode>(side ? 'marks' : 'fit')
  const [mark, setMark] = useState<MainMark | null>(null)
  const [dims, setDims] = useState(true)
  const [field, setField] = useState(false)
  const [hex, setHex] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const leaving = useRef(false)
  usePageTitle(`Лекало · ${draft.name.trim() || 'Нове'}`)

  const group = ix.groups.get(draft.groupId)
  const linked = group ? linkKeys(group) : []
  const colors = previewColors(group?.swatches)
  const color = colors.some((c) => c.hex === hex) ? hex! : colors[0].hex
  const order = sizesOf(ix, draft.groupId)
  const missing = order.filter((s) => !draft.sizes.some((r) => r.size === s))
  const row = draft.sizes.find((r) => r.size === size) ?? baseSize(draft)
  const wrong = templateError(draft, linked)
  const dirty = JSON.stringify(draft) !== JSON.stringify(base)

  // a half-typed number does not break the picture: the last good row stays
  const [good, setGood] = useState<GarmentSize>(row)
  if (row !== good && !rowError(row)) setGood(row)
  const shape = useStable(shapeOf(draft, good))
  const garment = useMemo(() => ({ ...garmentShape({ neck: shape.neck, fit: shape.fit, photos: draft.photos, sizes: draft.sizes }, good), shape }), [shape, good, draft.photos, draft.sizes])
  const photo = view === 'solid' ? undefined : draft.photos?.[view]
  const shown = photo && garment.photos?.[view as ShirtSide] ? mode : 'fit'
  const columns = columnsOf(draft)

  const patch = (p: Partial<GarmentInput>) => setDraft((d) => ({ ...d, ...p }))
  const setMeasure = (s: string, key: ColumnKey, v: number) => setDraft((d) => syncWithPhoto({ ...d, sizes: d.sizes.map((r) => (r.size === s ? { ...r, [key]: v } : r)) }))
  /** a new photo takes the points imported for its side */
  const addPhoto = (at: ShirtSide, p: GarmentPhoto) => {
    const { [at]: imported, ...left } = draft.points ?? {}
    setPhoto(at, imported ? placeFromFile(p, imported) : p)
    if (imported) patch({ points: Object.keys(left).length ? left : undefined })
  }
  /** null takes the photo away; a template without photos has no field for them */
  const setPhoto = (side: ShirtSide, p: GarmentPhoto | null) =>
    setDraft(({ photos, ...d }) => {
      const rest = Object.entries({ ...photos, [side]: p }).filter(([, x]) => x)
      return rest.length ? syncWithPhoto({ ...d, photos: Object.fromEntries(rest) }) : d
    })
  const photoSize = draft.photos?.front?.size ?? draft.photos?.back?.size ?? null
  const setPhotoSize = (to: string) => setDraft((d) => syncWithPhoto({ ...d, photos: Object.fromEntries(Object.entries(d.photos ?? {}).map(([k, x]) => [k, { ...x, size: to }])) }))
  const removeSize = (s: string) => {
    const sizes = draft.sizes.filter((r) => r.size !== s)
    patch({ sizes })
    if (s === row.size) setSize(baseSize({ sizes }).size)
  }

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search))
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const save = async () => {
    setBusy(true)
    try {
      const t = id ? await saveGarment(id, draft) : await createGarment(draft)
      setBase(toInput(t))
      setDraft(toInput(t))
      qc.setQueryData<GarmentTemplate[]>(garmentKeys.all, (all) => all && (id ? all.map((x) => (x.id === t.id ? t : x)) : [...all, t]))
      toast.success('Лекало збережено')
      if (!id) {
        leaving.current = true
        navigate(`${LIST}/${t.id}`, { replace: true })
      }
    } catch (e) {
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await deleteGarment(id!)
      toast.success(`Лекало «${base.name}» видалено`)
      leaving.current = true
      // the page still shows this template while the list is being replaced
      navigate(LIST)
      void qc.invalidateQueries({ queryKey: garmentKeys.all })
    } catch (e) {
      setDeleting(false)
      setBusy(false)
      toast.error('Не вдалося видалити', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        <Button onClick={() => void save()} disabled={busy || Boolean(wrong) || (Boolean(id) && !dirty)} title={wrong ?? undefined}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
          Зберегти
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => (id && dirty ? setDraft(base) : navigate(LIST))}>
          Скасувати
        </Button>
        {id && (
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon" aria-label="Дублювати лекало" title="Дублювати лекало" disabled={busy} onClick={() => navigate(`${LIST}/new?from=${id}`)}>
              <Copy />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Видалити лекало" title="Видалити лекало" disabled={busy} onClick={() => setDeleting(true)}>
              <Trash2 />
            </Button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className={cn('grid items-start gap-4 phone:grid-cols-1', columns.length > 5 && shown !== 'marks' ? 'grid-cols-[minmax(0,1fr)_640px]' : 'grid-cols-[minmax(0,1fr)_480px]')}>
          <section aria-label="Малюнок" className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center gap-2 px-3 py-2">
              <Segmented<View>
                ariaLabel="Вигляд"
                value={view}
                onChange={setView}
                options={[
                  { value: 'front', label: 'Перед' },
                  { value: 'back', label: 'Спина' },
                  ...(has3d() ? [{ value: 'solid' as const, label: '3D' }] : []),
                ]}
              />
              <div className="ml-auto">
                <Colors colors={colors} value={color} onChange={setHex} />
              </div>
            </div>
            {view !== 'solid' && (
              <div className="flex items-center gap-2 px-3 pb-2">
                {photo && (
                  <Segmented<PhotoMode>
                    ariaLabel="Фото"
                    value={shown}
                    onChange={setMode}
                    options={[
                      { value: 'fit', label: 'За мірками' },
                      { value: 'raw', label: 'Без підгону' },
                      { value: 'marks', label: 'Точки' },
                    ]}
                  />
                )}
                <div className="flex h-8 items-center gap-1">
                  {shown !== 'marks' && <Toggle on={dims} label="Мірки" onChange={setDims} />}
                  {shown === 'fit' && <Toggle on={field} label="Поле друку" onChange={setField} />}
                </div>
              </div>
            )}
            <div className={cn('bg-muted', view === 'solid' ? 'h-[578px]' : 'h-[538px]')}>
              {view === 'solid' ? (
                <Shirt3D className="size-full" shape={shape} hex={color} label="Футболка у 3D" />
              ) : photo && shown === 'marks' ? (
                <PhotoMarks className="block size-full" photo={photo} active={mark} onActive={setMark} onChange={(key, marks) => setPhoto(view, placeByHand(photo, [key], marks))} />
              ) : (
                <MeasuredShirt className="block size-full" garment={garment} side={view} hex={color} active={active} raw={shown === 'raw'} dims={dims} field={field} />
              )}
            </div>
          </section>

          <div className="flex min-w-0 flex-col gap-4">
            <section aria-label="Лекало" className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border bg-card p-4">
              <Field label="Назва">
                <Input aria-label="Назва" value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
              </Field>
              <MenuField label="Група номенклатури" value={draft.groupId || null} groups={[{ items: garmentGroups(ix).map((g) => ({ value: g.id, label: g.name })) }]} onChange={(v) => v && v !== draft.groupId && patch({ groupId: v, attributes: {} })} />
              {linked.map((key) => (
                <MenuField key={key} label={key} value={draft.attributes[key] ?? null} groups={[{ items: attributeValues(ix, [{ groupId: draft.groupId, excludedItemIds: [] }], key).map((v) => ({ value: v, label: v })) }]} onChange={(v) => v && patch({ attributes: { ...draft.attributes, [key]: v } })} />
              ))}
              <Switch2<Neck> label="Горловина" value={draft.neck} labels={NECK_LABEL} onChange={(neck) => patch({ neck })} />
              <Switch2<Fit> label="Силует" value={draft.fit} labels={FIT_LABEL} onChange={(fit) => setDraft((d) => ({ ...d, fit, sizes: fit === 'waist' ? d.sizes.map((r) => ({ ...r, waist: r.waist ?? Math.round(r.width * 0.93), hem: r.hem ?? r.width })) : d.sizes }))} />
              {(['front', 'back'] as const).map((side) => (
                <PhotoTile
                  key={side}
                  label={SIDE_LABEL[side]}
                  photo={draft.photos?.[side]}
                  size={photoSize ?? row.size}
                  onChange={(p, fresh) => {
                    if (p && fresh) addPhoto(side, p)
                    else setPhoto(side, p)
                    if (!p) return
                    setView(side)
                    // the marks of a new photo are only a guess
                    if (fresh) setMode('marks')
                  }}
                />
              ))}
              {photoSize && <MenuField label="Розмір на фото" value={photoSize} groups={[{ items: draft.sizes.map((r) => ({ value: r.size, label: r.size })) }]} onChange={(v) => v && setPhotoSize(v)} />}
            </section>

            {photo && shown === 'marks' && <Points side={SIDE_LABEL[view as ShirtSide]} photo={photo} active={mark} onActive={setMark} onConfirm={(keys) => setPhoto(view as ShirtSide, placeByHand(photo, keys))} />}
            <section hidden={Boolean(photo && shown === 'marks')} className="overflow-hidden rounded-lg border bg-card">
              <div className="card-head">
                <h2 className="m-0 text-sm font-semibold">Мірки, мм</h2>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="ml-auto" disabled={!missing.length}>
                      <Plus />
                      Розмір
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {missing.map((s) => (
                      <DropdownMenuItem
                        key={s}
                        onSelect={() => {
                          setDraft((d) => syncWithPhoto({ ...d, sizes: addSize(d.sizes, s, order) }))
                          setSize(s)
                        }}
                      >
                        {s}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <Sizes columns={columns} rows={draft.sizes} size={row.size} active={active} onPick={(s, key) => (setSize(s), key && setActive(key))} onChange={setMeasure} onRemove={removeSize} />
            </section>
          </div>
        </div>
      </div>

      <Ask open={deleting} title="Видалити лекало?" text={`Вироби лекала «${base.name}» показуватимуться стандартною футболкою без відступів від краю.`} no="Скасувати" yes="Видалити" busy={busy} onNo={() => setDeleting(false)} onYes={() => void remove()} />
      <Ask open={blocker.state === 'blocked'} title="Вийти без збереження?" text={`Зміни лекала «${draft.name.trim() || 'нове'}» буде втрачено.`} no="Залишитись" yes="Вийти без збереження" onNo={() => blocker.reset?.()} onYes={() => blocker.proceed?.()} />
    </>
  )
}

/** the points of a side: filled — in its place, empty — only a guess until it is moved or confirmed */
function Points({ side, photo, active, onActive, onConfirm }: { side: string; photo: GarmentPhoto; active: MainMark | null; onActive: (k: MainMark) => void; onConfirm: (keys: MainMark[]) => void }) {
  const open = MAIN_MARKS.filter((k) => !isPlaced(photo, k))
  return (
    <section aria-label="Точки" className="overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 text-sm font-semibold">
          Точки, {side.toLowerCase()}{' '}
          <span className="num font-medium text-muted-foreground">
            {placedCount(photo)} з {MAIN_MARKS.length}
          </span>
        </h2>
        {open.length > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onConfirm(open)}>
            Підтвердити всі
          </Button>
        )}
      </div>
      <ul className="m-0 list-none p-0">
        {MAIN_MARKS.map((k) => {
          const placed = isPlaced(photo, k)
          return (
            <li key={k} onMouseEnter={() => onActive(k)} className={cn('flex h-10 items-center gap-2.5 border-b pr-2 pl-4 text-sm last:border-b-0', k === active && 'bg-muted shadow-[inset_3px_0_0_var(--primary)]')}>
              <i aria-hidden className={cn('size-3.5 flex-none rounded-full border-[3px] border-primary', placed ? 'bg-primary' : 'bg-white')} />
              <span className="flex-1">{MARK_LABEL[k]}</span>
              {placed ? (
                <span role="img" aria-label="Розставлено" title="Розставлено" className="mr-2 text-success [&>svg]:size-4">
                  <Check />
                </span>
              ) : (
                <Button variant="ghost" size="sm" aria-label={`Підтвердити: ${MARK_LABEL[k]}`} onClick={() => onConfirm([k])}>
                  Підтвердити
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** the same object while the values are the same: the picture is not built again */
function useStable(shape: ShirtShape): ShirtShape {
  const [kept, setKept] = useState(shape)
  if (JSON.stringify(kept) === JSON.stringify(shape)) return kept
  setKept(shape)
  return shape
}

const GROUPS = ['Виріб', 'Горло', 'Рукав'] as const

function Sizes({ columns, rows, size, active, onPick, onChange, onRemove }: { columns: MeasureColumn[]; rows: GarmentSize[]; size: string; active: ColumnKey; onPick: (size: string, key?: ColumnKey) => void; onChange: (size: string, key: ColumnKey, v: number) => void; onRemove: (size: string) => void }) {
  const [menu, setMenu] = useState<string | null>(null)
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <table className="tbl w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col style={{ width: 76 }} />
          </colgroup>
          <thead className="text-xs [&_th]:h-[34px] [&_th]:px-1">
            <tr>
              <th rowSpan={2} className="border-b text-left font-medium text-muted-foreground">
                {SIZE_ATTRIBUTE}
              </th>
              {GROUPS.map((g) => (
                <th key={g} colSpan={columns.filter((c) => c.group === g).length} scope="colgroup" className="font-medium">
                  {g}
                </th>
              ))}
            </tr>
            {/* the first cell of a table row has a wide left padding; here it is the second column */}
            <tr className="[&>th]:pl-1!">
              {columns.map((c) => (
                <th key={c.key} className={cn('border-b font-normal', c.key === active ? 'text-primary' : 'text-muted-foreground')}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const on = r.size === size
              return (
                <tr key={r.size} aria-selected={on} onContextMenu={() => setMenu(r.size)} className={cn('[&>td]:h-[46px] [&>td]:border-b [&>td]:px-1 [&>td]:py-[5px]', on && '[&>td]:bg-muted [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]')}>
                  <td>
                    <button type="button" aria-pressed={on} onClick={() => onPick(r.size)} className="-ml-2 h-8 min-w-11 cursor-pointer rounded-md border-none bg-transparent px-2 text-left text-sm font-semibold">
                      {r.size}
                    </button>
                  </td>
                  {columns.map((c) => (
                    <td key={c.key}>
                      <Cell label={`${r.size}, ${c.group.toLowerCase()}, ${c.label.toLowerCase()}`} value={r[c.key] ?? 0} error={measureError(c, r[c.key] ?? 0)} onFocus={() => onPick(r.size, c.key)} onChange={(v) => onChange(r.size, c.key, v)} />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <ContextMenuItem variant="destructive" disabled={rows.length < 2 || !menu} onSelect={() => menu && onRemove(menu)}>
          <Trash2 />
          Видалити розмір {menu}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** an empty or broken number is 0: the row turns red and is not saved */
function Cell({ label, value, error, onFocus, onChange }: { label: string; value: number; error: string | null; onFocus: () => void; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      inputMode="numeric"
      aria-label={label}
      aria-invalid={Boolean(error) || undefined}
      title={error ?? undefined}
      value={text ?? (value ? String(value) : '')}
      onFocus={(e) => {
        onFocus()
        e.currentTarget.select()
      }}
      onChange={(e) => {
        setText(e.target.value)
        onChange(Math.max(0, Math.round(parseNum(e.target.value) ?? 0)))
      }}
      onBlur={() => setText(null)}
      className="num h-9 px-1 text-center shadow-none"
    />
  )
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <Button variant="ghost" size="sm" aria-pressed={on} onClick={() => onChange(!on)} className={cn(on && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary')}>
      {label}
    </Button>
  )
}

/** a side of the shirt: its photo or a place to add one */
function PhotoTile({ label, photo, size, onChange }: { label: string; photo: GarmentPhoto | undefined; size: string; onChange: (p: GarmentPhoto | null, fresh?: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const add = async (file: File) => {
    setBusy(true)
    try {
      onChange(await preparePhoto(file, size), true)
    } catch (e) {
      toast.error('Не вдалося додати фото', { description: e instanceof ApiError ? e.detail : 'Потрібне фото однієї футболки на рівному тлі' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn('relative flex h-[60px] min-w-0 items-center rounded-md border bg-card has-focus-visible:border-ring', !photo && 'border-dashed')}>
      <button type="button" disabled={busy} aria-label={photo ? `${label}: замінити фото` : `${label}: додати фото`} title={photo ? 'Замінити фото' : undefined} onClick={() => input.current?.click()} className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md border-none bg-transparent px-2.5 text-left outline-none hover:bg-accent/60">
        {photo ? <img src={photo.url} alt="" className="h-11 w-14 flex-none rounded bg-muted object-contain" /> : <span className="grid h-11 w-14 flex-none place-items-center text-muted-foreground [&>svg]:size-4">{busy ? <LoaderCircle className="animate-spin" /> : <Plus />}</span>}
        <span className="flex min-w-0 flex-col">
          <b className="text-sm font-semibold">{label}</b>
          <span className="truncate text-xs text-muted-foreground">{photo ? photo.name : 'Додати фото'}</span>
        </span>
      </button>
      {photo && (
        <Button variant="ghost" size="icon" className="mr-1 flex-none" aria-label={`${label}: прибрати фото`} title="Прибрати фото" onClick={() => onChange(null)}>
          <X />
        </Button>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void add(file)
        }}
      />
    </div>
  )
}

function Colors({ colors, value, onChange }: { colors: { name: string; hex: string }[]; value: string; onChange: (hex: string) => void }) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label="Колір" className="flex">
      {colors.map((c) => (
        <label key={c.name} title={c.name} className="relative size-7 cursor-pointer rounded-full border-2 border-transparent p-[3px] has-checked:border-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
          <input type="radio" name={name} aria-label={c.name} checked={c.hex === value} onChange={() => onChange(c.hex)} className="absolute inset-0 m-0 size-full cursor-[inherit] opacity-0" />
          <i aria-hidden className="block size-full rounded-full border border-foreground/22" style={{ background: c.hex }} />
        </label>
      ))}
    </div>
  )
}

function Switch2<T extends string>({ label, value, labels, onChange }: { label: string; value: T; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <Field label={label} plain>
      <Segmented<T> ariaLabel={label} value={value} onChange={onChange} options={(Object.entries(labels) as [T, string][]).map(([v, l]) => ({ value: v, label: l }))} className="flex h-10 [&>button]:h-9 [&>button]:flex-1 [&>button]:justify-center [&>button]:text-sm" />
    </Field>
  )
}

function Ask({ open, title, text, no, yes, busy, onNo, onYes }: { open: boolean; title: string; text: string; no: string; yes: string; busy?: boolean; onNo: () => void; onYes: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onNo()}>
      <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
        <DialogTitle className="text-xl leading-7">{title}</DialogTitle>
        <DialogDescription>{text}</DialogDescription>
        <DialogFooter>
          <Button variant="ghost" onClick={onNo} autoFocus>
            {no}
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onYes}>
            {yes}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
