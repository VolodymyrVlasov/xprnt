import { code128 } from '@/lib/code128'
import { formatDate, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'

import { chargedWeight, placeOf, pointText, ttnText } from './model'
import type { ShipmentLabel } from './types'

/** inline styles: the same markup is printed from a separate document, which has no styles of the app */
const S = {
  page: { width: '100mm', height: '100mm', boxSizing: 'border-box', padding: '4mm', background: '#fff', color: '#000', display: 'flex', flexDirection: 'column', gap: '2.5mm', fontFamily: 'Inter, Arial, sans-serif', fontSize: '3.4mm', lineHeight: 1.35, overflow: 'hidden' },
  row: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3mm' },
  small: { fontSize: '2.8mm', color: '#444', display: 'block' },
} satisfies Record<string, React.CSSProperties>

const Cell = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div style={{ minWidth: 0 }}>
    <span style={S.small}>{label}</span>
    <b style={{ fontWeight: 600 }}>{children}</b>
  </div>
)

export function Barcode({ digits, height }: { digits: string; height: string }) {
  const widths = code128(digits)
  const total = widths.reduce((a, b) => a + b, 0)
  const bars = widths.map((w, i) => ({ w, x: widths.slice(0, i).reduce((a, b) => a + b, 0), bar: i % 2 === 0 })).filter((b) => b.bar)
  return (
    <svg viewBox={`0 0 ${total} 10`} preserveAspectRatio="none" shapeRendering="crispEdges" style={{ width: '100%', height, display: 'block' }} role="img" aria-label={`Штрихкод ${digits}`}>
      {bars.map((b) => (
        <rect key={b.x} x={b.x} y={0} width={b.w} height={10} fill="#000" />
      ))}
    </svg>
  )
}

/**
 * Marking 100 × 100 mm of one seat (Ttn-Label). STAND-IN: the backend returns the PDF of Nova Poshta
 * (printMarking), and that one goes on the parcel.
 */
export function TtnLabel({ label: { shipment: s, companyName, orderNumber }, seat }: { label: ShipmentLabel; seat: number }) {
  return (
    <div style={S.page} className="ttn-label">
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <b>Нова Пошта</b>
        <span>
          {formatDate(`${s.date}T00:00:00`)} · {seat + 1} / {s.seats.length}
        </span>
      </div>
      <div style={S.row}>
        <Cell label="Від">
          {companyName}
          <br />
          {s.senderCity}, {pointText(s.senderPoint)}
        </Cell>
        <Cell label="Кому">
          {s.recipient}
          <br />
          {formatPhone(s.phone)}
        </Cell>
      </div>
      <div style={{ borderTop: '0.5mm solid #000', borderBottom: '0.5mm solid #000', padding: '1.5mm 0', fontSize: s.kind === 'address' ? '4.6mm' : '5.4mm', lineHeight: 1.25, fontWeight: 700 }}>
        {s.city} · {placeOf(s)}
      </div>
      <div style={{ ...S.row, gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Cell label="Вага">{String(chargedWeight([s.seats[seat]])).replace('.', ',')} кг</Cell>
        <Cell label="Вартість">{formatMoney(s.declared, 0)}</Cell>
        <Cell label="Замовлення">{orderNumber}</Cell>
      </div>
      <div style={{ marginTop: 'auto' }}>
        <Barcode digits={s.ttn} height="20mm" />
        <div style={{ textAlign: 'center', fontFamily: 'JetBrains Mono, monospace', fontSize: '4.6mm' }}>{ttnText(s.ttn)}</div>
      </div>
    </div>
  )
}
