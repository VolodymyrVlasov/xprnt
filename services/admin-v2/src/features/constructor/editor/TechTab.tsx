import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { defaultValues } from '../model/inputs'
import { getParam } from '../model/params'
import type { SourceIndex } from '../model/sources'
import type { ColorModel, FileFormat, Product, Requirement, Tech, TechRule } from '../types'
import { layoutCaption, productLayout } from './layout'
import { NumInput, Pad, PanelShell } from './panels/chrome'
import { COLOR_LABEL, FONTS_LABEL, FORMAT_LABEL, LEVEL_LABEL, optionKeyName, ORIENTATION_LABEL, REQUIREMENT_LABEL, REQUIREMENT_UNIT, REQUIREMENT_VALUES, REQUIREMENTS, ruleOptions, ruleText } from './rules'
import { ItemScheme, SheetScheme } from './schemes'
import { presetLabel } from './summary'

const NO_LAYOUT = new Set(['tshirt', 'cup'])
const SHEET_TEMPLATES = new Set(['sheet', 'booklet', 'sticker'])
const MULTI: Requirement[] = ['colorModel', 'formats']

/** «Тех. вимоги» (Cnst-Tech): Розкладка · Вимоги до макета · Вимоги за опцією */
export function TechTab({ product, ix, onChange }: { product: Product; ix: SourceIndex; onChange: (tech: Tech) => void }) {
  const t = product.tech
  const set = (patch: Partial<Tech>) => onChange({ ...t, ...patch })
  const [focus, setFocus] = useState<string | null>(null)
  const [rule, setRule] = useState<TechRule | null>(null)
  const layout = useMemo(() => productLayout(product, ix), [product, ix])
  const options = useMemo(() => ruleOptions(product, ix), [product, ix])
  const item = useMemo(() => itemSize(product, ix), [product, ix])
  const spring = getParam(product, 'binding')?.items.some((i) => i.enabled && i.type === 'spring')
  const focusOn = (key: string) => ({ onFocus: () => setFocus(key), onBlur: () => setFocus(null) })
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  return (
    <div className="flex w-full flex-col gap-4">
      {!NO_LAYOUT.has(product.templateKey ?? '') && (
        <Card title="Розкладка" caption={layoutCaption(layout)}>
          <div className="grid grid-cols-2 content-start gap-4">
            <div {...focusOn('bleed')}>
              <NumInput label="Виліт · bleed" unit="мм" min={0} value={t.bleedMm} onChange={(bleedMm) => set({ bleedMm })} />
            </div>
            <div {...focusOn('gap')}>
              <NumInput label="Відступ між виробами · gap" unit="мм" min={0} value={t.gapMm} onChange={(gapMm) => set({ gapMm })} />
            </div>
            {SHEET_TEMPLATES.has(product.templateKey ?? '') && (
              <NumInput label="Приладка · makeready" unit="арк" min={0} value={t.makeready} onChange={(makeready) => set({ makeready: Math.round(makeready) })} />
            )}
            <Field label="Поворот на аркуші">
              <Select value={t.rotate ? 'yes' : 'no'} onValueChange={(v) => set({ rotate: v === 'yes' })}>
                <SelectTrigger className="w-full" aria-label="Поворот на аркуші">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Дозволено</SelectItem>
                  <SelectItem value="no">Заборонено</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <SheetScheme layout={layout} focus={focus} />
        </Card>
      )}

      <Card title="Вимоги до макета" caption={item ? item.caption : ''}>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-4">
            <div {...focusOn('safe')}>
              <NumInput label="Безпечна зона" unit="мм" min={0} value={t.safeMm} onChange={(safeMm) => set({ safeMm })} />
            </div>
            {spring && <NumInput label="Зона пружини" unit="мм" min={0} value={t.springZoneMm} onChange={(springZoneMm) => set({ springZoneMm })} />}
            <NumInput label="Допуск розміру, ±" unit="мм" min={0} value={t.sizeToleranceMm} onChange={(sizeToleranceMm) => set({ sizeToleranceMm })} />
            <NumInput label="Мін. роздільність" unit="dpi" min={1} value={t.minDpi} onChange={(minDpi) => set({ minDpi: Math.round(minDpi) })} />
            <NumInput label="Сумарне покриття (TAC)" unit="%" min={1} value={t.tacMax} onChange={(tacMax) => set({ tacMax: Math.round(tacMax) })} />
            <ListSelect label="Шрифти" value={t.fonts} labels={FONTS_LABEL} onChange={(fonts) => set({ fonts })} />
            <ListSelect label="Орієнтація" value={t.orientation} labels={ORIENTATION_LABEL} onChange={(orientation) => set({ orientation })} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Chips label="Колірна модель" labels={COLOR_LABEL} value={t.colorModels} onToggle={(v: ColorModel) => set({ colorModels: toggle(t.colorModels, v) })} />
            <Chips label="Формати" labels={FORMAT_LABEL} value={t.formats} onToggle={(v: FileFormat) => set({ formats: toggle(t.formats, v) })} />
          </div>
        </div>
        {item ? <ItemScheme width={item.width} height={item.height} round={item.round} bleed={t.bleedMm} safe={t.safeMm} focus={focus} /> : <p className="m-0 self-center text-center text-sm text-muted-foreground">Задайте розмір за замовчуванням</p>}
      </Card>

      <section className="overflow-hidden rounded-lg border bg-card">
        <header className="flex h-11 items-center justify-between border-b pr-2 pl-4">
          <h2 className="m-0 text-sm font-semibold">Вимоги за опцією</h2>
          <Button variant="ghost" size="sm" onClick={() => setRule(blankRule(options))}>
            <Plus /> Вимога
          </Button>
        </header>
        {t.rules.length === 0 ? (
          <p className="m-0 px-4 py-6 text-center text-sm text-muted-foreground">Вимог за опцією немає</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {t.rules.map((r) => {
              const opt = options.find((o) => o.key === r.optionKey)
              const active = Boolean(opt?.enabled)
              return (
                <li key={r.id} className={cn('flex min-h-[42px] cursor-pointer items-center gap-4 border-b pr-2 pl-4 text-sm last:border-b-0 hover:bg-muted/50', !active && 'opacity-50')} onClick={() => setRule(r)} title={active ? undefined : 'Опцію вимкнено у виробі — вимога не діє'}>
                  <span className="w-40 flex-none truncate">{opt?.label ?? optionKeyName(r.optionKey)}</span>
                  <span className="min-w-0 flex-1 truncate">{ruleText(r)}</span>
                  <span className={cn('flex-none rounded-sm px-2 py-0.5 text-xs', r.level === 'error' ? 'border text-foreground' : 'bg-muted text-muted-foreground')}>{LEVEL_LABEL[r.level]}</span>
                  <Button variant="ghost" size="icon-sm" aria-label="Редагувати вимогу" onClick={(e) => (e.stopPropagation(), setRule(r))}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Видалити вимогу" onClick={(e) => (e.stopPropagation(), set({ rules: t.rules.filter((x) => x.id !== r.id) }))}>
                    <Trash2 />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {rule && (
        <RulePanel
          key={rule.id}
          rule={rule}
          product={product.name}
          options={options}
          onCancel={() => setRule(null)}
          onApply={(r) => {
            const exists = t.rules.some((x) => x.id === r.id)
            set({ rules: exists ? t.rules.map((x) => (x.id === r.id ? r : x)) : [...t.rules, r] })
            setRule(null)
          }}
        />
      )}
    </div>
  )
}

function Card({ title, caption, children }: { title: string; caption: string; children: [React.ReactNode, React.ReactNode] }) {
  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <header className="flex h-11 items-center justify-between gap-4 border-b px-4">
        <h2 className="m-0 text-sm font-semibold">{title}</h2>
        <span className="truncate text-xs text-muted-foreground">{caption}</span>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)_420px]">
        <div className="p-4">{children[0]}</div>
        <div className="flex items-center justify-center border-l p-4">{children[1]}</div>
      </div>
    </section>
  )
}

function ListSelect<T extends string>({ label, value, labels, onChange }: { label: string; value: T; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(labels) as T[]).map((k) => (
            <SelectItem key={k} value={k}>
              {labels[k]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

/** several values; filled = allowed */
function Chips<T extends string>({ label, labels, value, onToggle }: { label: string; labels: Record<T, string>; value: T[]; onToggle: (v: T) => void }) {
  return (
    <Field label={label} plain>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {(Object.keys(labels) as T[]).map((k) => {
          const on = value.includes(k)
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => onToggle(k)} className={cn('h-7 rounded-full border px-3 text-xs font-medium transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
              {labels[k]}
            </button>
          )
        })}
      </div>
    </Field>
  )
}

/** the default size for the item scheme: the size param, otherwise the default print place preset */
function itemSize(p: Product, ix: SourceIndex): { width: number; height: number; round: boolean; caption: string } | null {
  const size = getParam(p, 'size')
  if (size) {
    const v = defaultValues(p, ix).size
    if (!v) return null
    const round = size.fields.diameter.enabled && v.diameter > 0
    const width = round ? v.diameter : v.width
    const height = round ? v.diameter : v.height
    if (width <= 0 || height <= 0) return null
    const preset = v.preset !== null ? size.presets[v.preset] : null
    const label = presetLabel(preset ?? { name: '', width, height, diameter: round ? width : 0 })
    return { width, height, round, caption: `${label} мм` }
  }
  const places = getParam(p, 'places')
  const preset = places?.presets[places.defaultPreset ?? 0]
  if (!preset) return null
  return { width: preset.width, height: preset.height, round: false, caption: `${preset.name} · ${formatInt(preset.width)} × ${formatInt(preset.height)} мм` }
}

function blankRule(options: { key: string; enabled: boolean }[]): TechRule {
  return { id: `r-${Date.now().toString(36)}`, optionKey: options.find((o) => o.enabled)?.key ?? '', requirement: 'cutLayer', value: '', level: 'error' }
}

/** Cnst-Tech-Rule: Опція · Вимога · Значення · Рівень */
function RulePanel({ rule, product, options, onCancel, onApply }: { rule: TechRule; product: string; options: { key: string; label: string; enabled: boolean }[]; onCancel: () => void; onApply: (r: TechRule) => void }) {
  const [r, setR] = useState(rule)
  const listed = REQUIREMENT_VALUES[r.requirement]
  const unit = REQUIREMENT_UNIT[r.requirement]
  const picks = options.filter((o) => o.enabled || o.key === r.optionKey)
  const changeRequirement = (requirement: Requirement) => {
    const values = REQUIREMENT_VALUES[requirement]
    setR({ ...r, requirement, value: values ? (MULTI.includes(requirement) ? '' : Object.keys(values)[0]) : '' })
  }
  const multi = MULTI.includes(r.requirement)
  const selected = r.value.split(',').filter(Boolean)
  return (
    <PanelShell open kicker="Тех. вимоги" width={460} product={product} title="Вимога за опцією" onCancel={onCancel} onApply={() => onApply({ ...r, value: r.value.trim() })} applyDisabled={!r.optionKey || !r.value.trim()}>
      <Pad className="gap-4 py-6">
        <Field label="Опція">
          <Select value={r.optionKey || undefined} onValueChange={(optionKey) => setR({ ...r, optionKey })}>
            <SelectTrigger className="w-full" aria-label="Опція">
              <SelectValue placeholder="Виберіть опцію" />
            </SelectTrigger>
            <SelectContent>
              {picks.map((o) => (
                <SelectItem key={o.key} value={o.key}>
                  {o.label}
                </SelectItem>
              ))}
              {r.optionKey && !picks.some((o) => o.key === r.optionKey) && <SelectItem value={r.optionKey}>{optionKeyName(r.optionKey)}</SelectItem>}
            </SelectContent>
          </Select>
        </Field>
        <ListSelect label="Вимога" value={r.requirement} labels={Object.fromEntries(REQUIREMENTS.map((k) => [k, REQUIREMENT_LABEL[k]])) as Record<Requirement, string>} onChange={changeRequirement} />
        {listed && multi ? (
          <Chips
            label="Значення"
            labels={listed}
            value={selected}
            onToggle={(v) => setR({ ...r, value: (selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]).join(',') })}
          />
        ) : listed ? (
          <ListSelect label="Значення" value={r.value} labels={listed} onChange={(value) => setR({ ...r, value })} />
        ) : unit ? (
          <NumInput label="Значення" unit={unit} min={0} value={Number(r.value) || 0} onChange={(v) => setR({ ...r, value: String(v) })} />
        ) : (
          <Field label="Значення">
            <Input value={r.value} onChange={(e) => setR({ ...r, value: e.target.value })} aria-label="Значення" placeholder={r.requirement === 'whiteLayer' ? 'White' : 'CutContour'} maxLength={60} />
          </Field>
        )}
        <ListSelect label="Рівень" value={r.level} labels={LEVEL_LABEL} onChange={(level) => setR({ ...r, level })} />
      </Pad>
    </PanelShell>
  )
}
