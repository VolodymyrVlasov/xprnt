/**
 * Default look of the calculator per template (boards Cnst-Desk*, 26–27.12.2026): the order and visibility of its blocks.
 * It is stored in the product (`view`), so the future block editor only changes this data.
 */
import type { AudienceView, BlockId, BlockWidth, ProductView, TemplateKey, ViewBlock } from '@/features/constructor/types'

const b = (id: BlockId, width?: BlockWidth): ViewBlock => ({ id, visible: true, ...(width ? { width } : {}) })
const section = (id: BlockId, blocks: ViewBlock[]): ViewBlock => ({ id, visible: true, blocks })
const FOOTER: ViewBlock[] = [b('breakdown'), b('multiRun')]

const admin = (left: ViewBlock[]): AudienceView => ({ left, main: [b('numbers'), b('presets'), b('requirements')], side: [b('price'), b('sheetScheme')], footer: FOOTER })
const site = (left: ViewBlock[]): AudienceView => ({ left: [b('numbers'), b('presets'), ...left], main: [b('productScheme'), b('price'), b('requirements')], side: [], footer: [] })

const print = () => [b('print', 'half'), b('sheet', 'half')]
const paper = () => [b('material', 'wide'), b('print', 'narrow')]

export function templateView(key: TemplateKey): ProductView {
  switch (key) {
    case 'sheet':
    case 'sticker': {
      const post = key === 'sheet' ? [b('post')] : []
      return {
        admin: admin([b('material'), ...print(), b('cut'), b('coating'), b('custom'), ...post]),
        site: site([b('material'), b('print', 'half'), b('cut', 'half'), b('coating'), b('custom'), ...post]),
      }
    }
    case 'booklet':
      return {
        admin: admin([
          b('binding'),
          section('cover', [b('material'), ...print(), b('coating'), b('custom')]),
          section('block', [b('material'), ...print(), b('coating')]),
          section('inserts', [b('material'), ...print(), b('coating')]),
          section('whole', [b('post')]),
        ]),
        site: site([b('binding'), section('cover', [...paper(), b('coating'), b('custom')]), section('block', [...paper(), b('coating')]), section('inserts', [...paper(), b('coating')]), section('whole', [b('post')])]),
      }
    case 'cup':
      return {
        admin: { left: [b('goods')], main: [b('numbers'), b('requirements')], side: [b('price'), b('productScheme')], footer: FOOTER },
        site: site([b('goods')]),
      }
    case 'tshirt':
      return {
        admin: { left: [b('goods'), b('print'), b('places')], main: [b('sizeTable'), b('requirements')], side: [b('price'), b('productScheme')], footer: FOOTER },
        site: { left: [b('goods'), b('print')], main: [b('productScheme'), b('places'), b('price'), b('requirements')], side: [], footer: [] },
      }
    case 'canvas': {
      const left = [b('material'), b('print'), b('stretch'), b('fixing')]
      return { admin: admin(left), site: site(left) }
    }
    // no approved look yet (wide format): plain fields in the order of the parameters
    default:
      return {
        admin: { left: [b('fields')], main: [b('requirements')], side: [b('price')], footer: FOOTER },
        site: { left: [b('fields')], main: [b('price'), b('requirements')], side: [], footer: [] },
      }
  }
}
