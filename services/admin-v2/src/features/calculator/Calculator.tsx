import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

import type { AddPanelContext } from '@/components/order/ItemsCard'
import type { OrderItem } from '@/components/order/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useCalculation, useProduct, useSources } from '@/features/constructor/api'
import { shirtFill, shirtItem } from '@/features/constructor/model/goods'
import { defaultValues } from '@/features/constructor/model/inputs'
import { getParam } from '@/features/constructor/model/params'
import { cutTypeOf } from '@/features/constructor/model/requirements'
import type { CalcValues } from '@/features/constructor/types'
import { CalcView } from '@/features/constructor/view/CalcView'
import { layoutOk, layoutReady } from '@/features/designer/model/layouts'
import { ApiError } from '@/lib/api'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { useCalcProducts } from './api'
import { DiscountEdit } from './DiscountEdit'
import { designFiles, expectedFiles, itemMaterials, itemParams, itemQty, mainMaterial } from './orderItem'
import { rememberRecent } from './recent'
import { StepBtn } from './StepBtn'
import { StepLayouts } from './StepLayouts'
import { StepPick } from './StepPick'
import type { Discount, ItemCalcConfig, LayoutFile, VdpFile } from './types'

type Step = 1 | 2 | 3

const NO_DISCOUNT: Discount = { value: 0, reason: '' }

/** a line saved by the calculator of the constructor model; older lines have other parameters and start from the defaults */
const storedConfig = (item: OrderItem | null): ItemCalcConfig | null => (item?.config && 'values' in item.config ? (item.config as unknown as ItemCalcConfig) : null)

/**
 * Calculator of the «+ Додати» mega panel (boards Calc-Pick, Calc-Params, Calc-Edit, Calc-Layout, Calc-Locked).
 * Step ② is the calculator of the constructor. Returns an OrderItem with a price snapshot.
 */
export function Calculator({ ctx, showPrices, canDiscount, onDowngrade }: { ctx: AddPanelContext; showPrices: boolean; canDiscount: boolean; onDowngrade?: () => void }) {
  const stored = storedConfig(ctx.editing)
  const locked = Boolean(ctx.locked)
  const editing = Boolean(ctx.editing && (stored || locked))
  const [step, setStep] = useState<Step>(locked ? 3 : editing ? 2 : 1)
  const [pickedId, setPickedId] = useState<string | null>(ctx.editing?.productId ?? null)
  // locked order line without a stored config: the product is matched by name (Calc-Locked)
  const all = useCalcProducts()
  const guessId = useMemo(() => {
    if (!locked || pickedId || !ctx.editing || !all.data) return null
    const stem = (x: string) => x.toLowerCase().split(/[\s,]+/).slice(0, 2).map((w) => w.slice(0, 5)).join(' ')
    const name = ctx.editing.name
    return all.data.find((p) => stem(p.name) === stem(name))?.id ?? all.data.find((p) => p.name.slice(0, 5).toLowerCase() === name.slice(0, 5).toLowerCase())?.id ?? null
  }, [locked, pickedId, ctx.editing, all.data])
  const productId = pickedId ?? guessId

  const [edited, setEdited] = useState<CalcValues | null>(stored?.values ?? null)
  const [discount, setDiscount] = useState<Discount>(stored?.discount ?? NO_DISCOUNT)
  const [files, setFiles] = useState<LayoutFile[]>(
    stored?.files ??
      (locked && ctx.editing?.files.layout ? [{ name: ctx.editing.files.layout, size: 1_800_000, preflight: { ok: true, dpi: 300, colorModel: 'CMYK', contour: ctx.editing.files.cutting !== undefined ? true : null, pages: 1, sizeMb: 1.8, dims: '', warnings: [] } }] : []),
  )
  const [vdpFile, setVdpFile] = useState<VdpFile | null>(stored?.vdpFile ?? null)
  /** step ② was opened by «Змінити розміщення» */
  const [placing, setPlacing] = useState(false)
  const [replaceAsk, setReplaceAsk] = useState(false)
  const [replacing, setReplacing] = useState(false)

  const sources = useSources()
  const ix = sources.ix
  const q = useProduct(productId ?? 'new')
  const product = productId && q.data?.id === productId ? q.data : undefined
  // until the manager changes anything, the values are the defaults of the product
  const defaults = useMemo(() => (product && ix ? defaultValues(product, ix) : null), [product, ix])
  const values = product && ix ? (edited ?? defaults) : null
  const live = useCalculation(productId ?? '', values, 'admin')
  // an order in production shows the prices it was sold for, not today's ones
  const sold = locked ? ctx.editing : null
  const snapshot = stored?.calc ?? live.data
  const calc = sold && snapshot ? { ...live, data: { ...snapshot, ...((values?.sets ?? 1) > 1 ? {} : { quantity: sold.qty }), total: sold.price, perItem: sold.qty ? sold.price / sold.qty : null } } : live
  const failed = calc.isError ? (calc.error instanceof ApiError ? calc.error.detail : 'Не вдалося порахувати') : null
  // the files of a T-shirt are part of its design
  const sides = product && values?.shirt ? (values.places ?? []).map((p) => values.design?.layouts?.find((l) => l.key === p.key)) : null
  const ready = Boolean(product && ix && values && calc.data?.total != null && !calc.pending && !failed)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [data-radix-popper-content-wrapper]')) ctx.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ctx])

  const pick = (id: string) => {
    if (id !== productId) {
      setPickedId(id)
      setEdited(null)
      setDiscount(NO_DISCOUNT)
      setFiles([])
      setVdpFile(null)
    }
    setReplacing(false)
    rememberRecent(id)
    setStep(2)
  }

  const toParams = () => {
    setPlacing(false)
    setStep(2)
  }

  const submit = (withLayouts: boolean) => {
    const r = calc.data
    if (!product || !ix || !values || !r || r.total === null) return
    const used = withLayouts && !sides ? files : []
    const param = getParam(product, 'shirt')
    const sold: CalcValues = values.design ? { ...values, design: { ...values.design, fill: shirtFill(ix, param, values.shirt), shirt: shirtItem(ix, param, values.shirt) } } : values
    const material = mainMaterial(values, ix)
    const cut = product.templateKey === 'sticker' && cutTypeOf(product, values, ix) !== ''
    const qty = itemQty(product, values, r)
    const off = Math.min(discount.value, r.total)
    const item: OrderItem = {
      id: ctx.editing?.id ?? crypto.randomUUID(),
      // «Наліпки круглі, вініл білий глянцевий»
      name: material ? `${product.name}, ${/^[А-ЯІЇЄҐ][а-яіїєґ]/.test(material) ? material.charAt(0).toLowerCase() + material.slice(1) : material}` : product.name,
      params: itemParams(product, values, ix),
      qty,
      unit: 'шт',
      // line total before the manual line discount (ItemsCard shows price − discount)
      price: r.total,
      discount: off,
      layoutOk: sides ? sides.length > 0 && sides.every(layoutReady) : used.length > 0,
      preflightOk: sides ? sides.length > 0 && sides.every(layoutOk) : used.length > 0 && used.every((f) => f.preflight?.ok),
      imposeOk: false,
      materials: itemMaterials(r),
      files: { ...(sides ? designFiles(product, values, ix) : { layout: used[0]?.name ?? null }), imposition: null, ...(cut ? { cutting: null, map: null } : {}) },
      minutes: r.minutes,
      productId: product.id,
      config: { values: sold, discount, files: used, vdpFile, calc: r } satisfies ItemCalcConfig as unknown as Record<string, unknown>,
    }
    ctx.onSubmit(item)
    toast.success(editing ? 'Зміни позиції збережено' : 'Виріб додано до замовлення', { description: `${product.name} · ${formatInt(qty)} шт${showPrices ? ` · ${formatMoney(r.total - off)}` : ''}` })
  }

  const okFiles = files.filter((f) => f.preflight?.ok).length
  const s1 = product?.name ?? 'Оберіть виріб'
  const s2 = sold
    ? `${sold.params} · ${formatInt(sold.qty)} шт`
    : product && ix && values ? [itemParams(product, values, ix), calc.data?.quantity ? `${formatInt(itemQty(product, values, calc.data))} шт` : ''].filter(Boolean).join(' · ') : '—'
  const readySides = sides?.filter(layoutReady) ?? []
  const hasLayouts = sides ? readySides.length > 0 : files.length > 0
  const s3 = sides
    ? hasLayouts
      ? `${readySides.length} з ${sides.length} · префлайт ${readySides.every(layoutOk) ? '✓' : 'з помилками'}`
      : sides.length ? `не завантажено · потрібно ${sides.length}` : 'без друку'
    : files.length
    ? `${files.length} ${plural(files.length, ['файл', 'файли', 'файлів'])} · префлайт ${okFiles === files.length ? '✓' : `${files.length - okFiles} з помилками`}${vdpFile ? ` · VDP ${formatInt(vdpFile.records)}` : ''}`
    : product && values && expectedFiles(product, values) > 1
      ? `не завантажено · потрібно ${expectedFiles(product, values)}`
      : 'не завантажено'

  const save = (
    <Button onClick={() => submit(true)} disabled={!ready}>
      <Check />
      {editing ? 'Зберегти зміни' : 'Додати до замовлення'}
    </Button>
  )
  const toLayouts = (
    <Button variant="outline" onClick={() => setStep(3)} disabled={!ready}>
      Макети
      <ChevronRight />
    </Button>
  )

  return (
    <div className="pointer-events-auto flex max-h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-card shadow-[0_16px_40px_rgb(0_0_0/0.14),0_2px_8px_rgb(0_0_0/0.06)]" aria-label="Калькулятор виробу">
      {/* step scale */}
      <div className="flex flex-none items-center gap-2 border-b py-3 pr-3 pl-4">
        <StepBtn n={1} label="Виріб" sub={s1} state={step === 1 ? 'cur' : productId ? 'done' : 'next'} locked={editing && !replacing} disabled={locked} onClick={() => (editing && !replacing ? setReplaceAsk(true) : setStep(1))} />
        <span className="h-0.5 min-w-6 flex-1 bg-border" />
        <StepBtn n={2} label="Параметри й розрахунок" sub={s2} state={step === 2 ? 'cur' : step === 3 ? 'done' : 'next'} disabled={!productId} onClick={toParams} />
        <span className="h-0.5 min-w-6 flex-1 bg-border" />
        <StepBtn n={3} label="Макети" sub={s3} state={step === 3 ? 'cur' : hasLayouts ? 'done' : 'next'} disabled={!ready} onClick={() => setStep(3)} />
        <Button variant="ghost" size="icon-sm" className="ml-2" aria-label="Закрити калькулятор" onClick={ctx.onClose}>
          <X />
        </Button>
      </div>

      {/* slides */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="flex w-[300%] items-start transition-transform duration-300 ease-out" style={{ transform: `translateX(-${(step - 1) * (100 / 3)}%)` }}>
          <div className={cn('w-1/3', step === 1 && 'px-5 py-4')} aria-hidden={step !== 1}>
            {step === 1 && <StepPick onPick={pick} current={productId} showPrices={showPrices} />}
          </div>
          <div className="w-1/3" aria-hidden={step !== 2}>
            {step === 2 &&
              (q.isError || sources.isError ? (
                <p className="m-0 p-5 text-destructive">{q.isError ? 'Виріб не знайдено: калькулятор вимкнено або виріб прибрано' : 'Не вдалося завантажити номенклатуру'}</p>
              ) : !product || !ix || !values ? (
                <div className="grid grid-cols-[35fr_65fr] gap-6 p-4">
                  <Skeleton className="h-[320px]" />
                  <Skeleton className="h-[320px]" />
                </div>
              ) : (
                <CalcView
                  product={product}
                  ix={ix}
                  values={values}
                  onChange={setEdited}
                  calc={calc.data}
                  pending={calc.pending}
                  error={failed}
                  audience="admin"
                  showPrices={showPrices}
                  locked={locked}
                  discount={discount.value}
                  startDesigning={placing}
                  onMultiRun={() => notImplemented('Кілька тиражів')}
                  before={
                    locked || editing ? (
                      toLayouts
                    ) : hasLayouts ? null : (
                      <Button variant="ghost" onClick={() => submit(false)} disabled={!ready}>
                        Додати без макета
                      </Button>
                    )
                  }
                  actions={
                    locked ? null : editing ? (
                      save
                    ) : (
                      <Button onClick={() => setStep(3)} disabled={!ready}>
                        Далі: макети
                        <ChevronRight />
                      </Button>
                    )
                  }
                  extraRow={
                    <>
                      <span className="min-w-0 truncate">Ручна знижка{discount.reason && <span className="text-muted-foreground"> · {discount.reason}</span>}</span>
                      <span className="ml-auto flex flex-none items-center gap-1">
                        {canDiscount && !locked && <DiscountEdit value={discount.value} reason={discount.reason} onApply={(value, reason) => setDiscount({ value, reason })} />}
                        <span className="num min-w-[96px] text-right">{discount.value ? `−${formatMoney(discount.value)}` : formatMoney(0)}</span>
                      </span>
                    </>
                  }
                />
              ))}
          </div>
          <div className="w-1/3" aria-hidden={step !== 3}>
            {step === 3 && !(product && ix && values && calc.data) && <Skeleton className="m-4 h-[240px]" />}
            {step === 3 && product && ix && values && calc.data && (
              <>
                <div className="p-4">
                  <StepLayouts
                    product={product}
                    ix={ix}
                    values={values}
                    quantity={itemQty(product, values, calc.data)}
                    files={files}
                    setFiles={setFiles}
                    vdpFile={vdpFile}
                    setVdpFile={setVdpFile}
                    locked={locked}
                    onDesign={(p) => setEdited({ ...values, ...p })}
                    onPlace={() => {
                      setPlacing(true)
                      setStep(2)
                    }}
                    onDowngrade={
                      onDowngrade &&
                      (() => {
                        ctx.onClose()
                        onDowngrade()
                      })
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-2 px-4 pt-2 pb-3">
                  <Button variant="ghost" onClick={toParams}>
                    <ChevronLeft />
                    Параметри
                  </Button>
                  {!locked && save}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <Dialog open={replaceAsk} onOpenChange={setReplaceAsk}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Замінити виріб?</DialogTitle>
          <DialogDescription>Параметри й макети цієї позиції буде скинуто — ви виберете інший виріб і розрахуєте його заново.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReplaceAsk(false)} autoFocus>
              Залишити
            </Button>
            <Button
              onClick={() => {
                setReplaceAsk(false)
                setReplacing(true)
                setStep(1)
              }}
            >
              Замінити виріб…
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
