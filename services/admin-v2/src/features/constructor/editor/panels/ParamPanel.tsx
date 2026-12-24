import { useState } from 'react'

import { derivationItems, paramLabel, replaceParam } from '../../model/params'
import type { SourceIndex } from '../../model/sources'
import type { Param, Product } from '../../types'
import { QuantityPanel, SizePanel } from './basic'
import { PanelShell } from './chrome'
import { FixingPanel, PlacesPanel, StretchPanel, VariantsPanel } from './goods'
import { CoatingSection, MaterialSection, OptionsSection, WorkPanel } from './groups'
import { BindingPanel, PartPanel } from './parts'

/**
 * The right panel of a parameter. Changes live in a local copy and reach the product only on
 * «Застосувати»; «Скасувати», ✕ and Esc discard them.
 */
export function ParamPanel({ param, product, ix, onApply, onClose }: { param: Param | null; product: Product; ix: SourceIndex; onApply: (p: Param) => void; onClose: () => void }) {
  return (
    <PanelBody key={param ? `${param.type}` : 'none'} param={param} product={product} ix={ix} onApply={onApply} onClose={onClose} />
  )
}

function PanelBody({ param, product, ix, onApply, onClose }: { param: Param | null; product: Product; ix: SourceIndex; onApply: (p: Param) => void; onClose: () => void }) {
  const [local, setLocal] = useState<Param | null>(() => (param ? structuredClone(param) : null))
  const title = param ? paramLabel(param.type, product.templateKey) : ''
  // print / cut / coating are derived from the materials as they are in the product
  const view = local ? { ...product, params: replaceParam(product.params, local) } : product
  return (
    <PanelShell open={param !== null} product={product.name} title={title} onCancel={onClose} onApply={() => local && onApply(local)}>
      {local && <Body p={local} set={setLocal} product={view} ix={ix} />}
    </PanelShell>
  )
}

function Body({ p, set, product, ix }: { p: Param; set: (p: Param) => void; product: Product; ix: SourceIndex }) {
  switch (p.type) {
    case 'size':
      return <SizePanel value={p} onChange={set} />
    case 'material':
      return <MaterialSection ix={ix} value={p} onChange={(v) => set({ ...v, type: 'material' })} />
    case 'print':
    case 'cut':
      return <OptionsSection ix={ix} kind={p.type} materials={derivationItems(product, ix)} value={p} onChange={(v) => set({ ...v, type: p.type })} />
    case 'coating':
      return <CoatingSection ix={ix} materials={derivationItems(product, ix)} value={p} onChange={(v) => set({ ...v, type: 'coating' })} />
    case 'post':
    case 'custom':
      return <WorkPanel ix={ix} groups={p.groups} custom={p.type === 'custom'} onChange={(groups) => set({ ...p, groups })} />
    case 'quantity':
      return <QuantityPanel value={p} onChange={(v) => set({ ...v, type: 'quantity' })} />
    case 'sets':
      return <QuantityPanel value={p} setsOnly={product.templateKey !== 'booklet'} onChange={(v) => set({ ...v, type: 'sets' })} />
    case 'cover':
    case 'block':
    case 'insert':
      return <PartPanel ix={ix} value={p} onChange={set} />
    case 'binding':
      return <BindingPanel ix={ix} value={p} onChange={set} />
    case 'shirt':
    case 'cup':
      return <VariantsPanel ix={ix} value={p} onChange={set} />
    case 'places':
      return <PlacesPanel value={p} onChange={set} />
    case 'stretch':
      return <StretchPanel ix={ix} value={p} onChange={set} />
    case 'fixing':
      return <FixingPanel ix={ix} value={p} onChange={set} />
  }
}
