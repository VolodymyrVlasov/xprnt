/** The printed sheets themselves. The markup goes to the printer as it is on the screen, see print.ts. */
import { encode } from 'uqr'

import { formatIban } from '@/features/companies/model'
import { needsReceipt } from '@/features/money/model'
import type { ReceiptView } from '@/features/money/types'
import { Barcode } from '@/features/shipments/TtnLabel'
import { ttnText } from '@/features/shipments/model'
import { formatDate, formatInt } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { format } from 'date-fns'
import { uk } from 'date-fns/locale'
import type { ReactNode } from 'react'

import { contractWith, dayText, type LabelSize, moneyText, numberWords, priceText, purposeText, sumWords, tonnes, vatOf } from './model'
import type { PrintBranch, PrintBuyer, PrintDoc, PrintLine, PrintSeller, Reconciliation } from './types'

/** fields of the window that belong to one document */
export interface SheetFields {
  number: string
  date: string
  dueDate: string
  iban: string
  basis: string
  carrier: string
  car: string
  trailer: string
  driver: string
  license: string
  unloading: string
  seats: number
  weight: number
}

const longDate = (iso: string) => format(new Date(`${iso}T00:00:00`), "d MMMM yyyy 'р.'", { locale: uk })
/** yellow on the screen, nothing on paper */
const Gap = ({ children }: { children: ReactNode }) => <span className="pf-gap">{children}</span>

const sellerCode = (s: PrintSeller) => (s.code ? `${s.codeLabel} ${s.code}` : <Gap>{s.codeLabel} не вказано</Gap>)
const buyerCode = (b: PrintBuyer) => (b.code ? `${b.code.length === 8 ? 'ЄДРПОУ' : 'РНОКПП'} ${b.code}` : '')
const list = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(', ')

function Seller({ s, iban }: { s: PrintSeller; iban?: string }) {
  return (
    <>
      <b>{s.fullName}</b>
      <br />
      {sellerCode(s)}
      {s.vat && (s.vatCode ? `, ІПН ${s.vatCode}` : <Gap>, ІПН не вказано</Gap>)}
      {s.address ? `, ${s.address}` : <Gap>, адресу не вказано</Gap>}
      {iban !== undefined && (
        <>
          <br />
          {iban ? `IBAN ${formatIban(iban)}` : <Gap>IBAN не вказано</Gap>}
        </>
      )}
      <br />
      {s.phone && `Тел. ${formatPhone(s.phone)}. `}
      {s.taxText}
    </>
  )
}

function Buyer({ b }: { b: PrintBuyer }) {
  const requisites = list(buyerCode(b), b.address)
  return (
    <>
      <b>{b.name}</b>
      {requisites && <br />}
      {requisites}
      {b.phone && <br />}
      {b.phone && `Тел. ${formatPhone(b.phone)}`}
    </>
  )
}

/** a line to sign on: who, signature, name */
const Sign = ({ post, name }: { post?: string; name?: string }) => (
  <div className="pf-ln">
    <span>
      {post && <i>{post}</i>}посада
    </span>
    <span>підпис</span>
    <span>
      {name && <i>{name}</i>}імʼя, прізвище
    </span>
  </div>
)

function Goods({ lines, total, vat }: { lines: PrintLine[]; total: number; vat: boolean }) {
  const col = vat ? ' з ПДВ' : ''
  return (
    <>
      <table>
        <thead>
          <tr>
            <th style={{ width: 30 }}>№</th>
            <th>Товар</th>
            <th style={{ width: 74 }}>Кількість</th>
            <th style={{ width: 42 }}>Од.</th>
            <th style={{ width: 82 }}>Ціна{col}, грн</th>
            <th style={{ width: 92 }}>Сума{col}, грн</th>
          </tr>
        </thead>
        <tbody>
          {lines.flatMap((l, i) => [
            l.order && l.order !== lines[i - 1]?.order && (
              <tr key={l.order} className="pf-o">
                <td colSpan={6}>Замовлення {l.order}</td>
              </tr>
            ),
            <tr key={i}>
              <td className="c">{i + 1}</td>
              <td>{l.name}</td>
              <td className="r">{formatInt(l.quantity)}</td>
              <td className="c">{l.unit}</td>
              <td className="r">{priceText(l.sum ?? 0, l.quantity)}</td>
              <td className="r">{moneyText(l.sum ?? 0)}</td>
            </tr>,
          ])}
        </tbody>
      </table>
      <div className="pf-sum">
        {vat && (
          <>
            <div>
              <span>Сума без ПДВ</span>
              <span>{moneyText(total - vatOf(total))}</span>
            </div>
            <div>
              <span>ПДВ 20 %</span>
              <span>{moneyText(vatOf(total))}</span>
            </div>
          </>
        )}
        <div className="b">
          <span>{vat ? 'Усього з ПДВ' : 'Усього'}</span>
          <span>{moneyText(total)}</span>
        </div>
        {!vat && (
          <div>
            <span>ПДВ</span>
            <span>Без ПДВ</span>
          </div>
        )}
      </div>
      <p className="pf-p">
        Усього найменувань {lines.length}, на суму {moneyText(total)} грн
        <br />
        <b>{sumWords(total)}</b>
      </p>
    </>
  )
}

interface SheetProps {
  doc: PrintDoc
  seller: PrintSeller
  branch: PrintBranch
  f: SheetFields
}

export function InvoiceSheet({ doc, seller, f }: SheetProps) {
  const total = doc.total ?? 0
  return (
    <article className="pf pf-rs">
      <h1 className="pf-t">
        Рахунок-фактура № {f.number} від {longDate(f.date)}
      </h1>
      <dl className="pf-kv">
        <dt>Постачальник</dt>
        <dd>
          <Seller s={seller} iban={f.iban} />
        </dd>
        <dt>Покупець</dt>
        <dd>
          <Buyer b={doc.buyer} />
        </dd>
        <dt>Підстава</dt>
        <dd>{f.basis}</dd>
        <dt>Оплатити до</dt>
        <dd>{dayText(f.dueDate)}</dd>
      </dl>
      <Goods lines={doc.lines} total={total} vat={seller.vat} />
      <p className="pf-p">
        Призначення платежу: <b>{purposeText(f.number, f.date, seller.vat, total)}</b>
      </p>
      <div className="pf-sg">
        <div>
          Рахунок виписав
          <Sign post={seller.signerPost} name={seller.signer} />
        </div>
      </div>
    </article>
  )
}

export function WaybillSheet({ doc, seller, branch, f }: SheetProps) {
  return (
    <article className="pf pf-rs">
      <h1 className="pf-t">
        Видаткова накладна № {f.number} від {longDate(f.date)}
      </h1>
      <dl className="pf-kv">
        <dt>Постачальник</dt>
        <dd>
          <Seller s={seller} />
        </dd>
        <dt>Покупець</dt>
        <dd>
          <Buyer b={doc.buyer} />
        </dd>
        <dt>Підстава</dt>
        <dd>{f.basis}</dd>
        <dt>Місце складання</dt>
        <dd>м. {branch.city}</dd>
      </dl>
      <Goods lines={doc.lines} total={doc.total ?? 0} vat={seller.vat} />
      <div className="pf-sg">
        <div>
          Відвантажив від постачальника
          <Sign post={seller.signerPost} name={seller.signer} />
        </div>
        <div>
          Отримав від покупця
          <Sign />
          <p style={{ margin: '14px 0 0' }}>За довіреністю № _______ від ______________</p>
        </div>
      </div>
    </article>
  )
}

// ---------------------------------------------------------------- 1-ТН

const Row = ({ children }: { children: ReactNode }) => <div className="tt-r">{children}</div>
const Cell = ({ label, flex = 1, children }: { label: string; flex?: number; children?: ReactNode }) => (
  <div className="tt-f" style={{ flex }}>
    <span>{label}</span>
    <b>{children}</b>
  </div>
)

/** columns of the back side: the last item is the number of the column in the form, one of them has none */
const TTN_COLUMNS: [string, number | undefined, string][] = [
  ['№ з/п', 26, '1'],
  ['Найменування вантажу (туші, напівтуші, четвертини, відруби, шматки мʼяса)** / номер контейнера; клас небезпечних речовин, до якого віднесено вантаж, у разі перевезення небезпечних вантажів', undefined, '2'],
  ['Ідентифікаційний номер тварини, від якої отримано сировину**', 86, '3'],
  ['Вид тварини**', 58, '4'],
  ['Температурний режим транспортування***', 106, ''],
  ['Одиниця вимірювання', 72, '5'],
  ['Кількість місць', 56, '6'],
  ['Ціна без ПДВ за одиницю, грн', 74, '7'],
  ['Загальна сума з ПДВ, грн', 78, '8'],
  ['Вид пакування', 68, '9'],
  ['Документи з вантажем', 94, '10'],
  ['Маса брутто, т', 56, '11'],
]

/**
 * Form № 1-ТН, both sides of a landscape A4: annex 7 to the Rules of road transportation (№ 363) as amended by the
 * order № 1727 of 12.12.2025, in force since 26.07.2026. Names of the fields and columns are those of the blank.
 */
export function TtnSheet({ doc, seller, branch, f }: SheetProps) {
  const total = doc.total ?? 0
  const own = list(seller.fullName, seller.code && `${seller.codeLabel} ${seller.code}`)
  const ownCar = !f.carrier.trim() || f.carrier.trim() === seller.shortName
  const waybill = doc.issued.findLast((x) => x.kind === 'waybill')
  const waybillText = `Видаткова накладна № ${waybill?.number ?? f.number} від ${dayText(waybill?.date ?? f.date)}`
  const mass = f.weight ? tonnes(f.weight) : ''
  const driver = f.driver.trim()
  return (
    <>
      <article className="pf land pf-rs">
        <div className="r" style={{ fontSize: 11 }}>
          Форма № 1-ТН
        </div>
        <h1 className="pf-t c">
          Товарно-транспортна накладна № {f.number} від {longDate(f.date)}
        </h1>
        <Row>
          <Cell label="Місце складання">м. {branch.city}</Cell>
        </Row>
        <Row>
          <Cell label="Автомобіль (марка, модель, тип, реєстраційний номер)" flex={1.5}>
            {f.car}
          </Cell>
          <Cell label="Причіп / напівпричіп">{f.trailer}</Cell>
        </Row>
        <Row>
          <Cell label="Вид перевезень">{ownCar ? 'Перевезення для власних потреб' : 'За договором перевезення'}</Cell>
          <Cell label="Місце, де зберігається автомобіль*" />
        </Row>
        <Row>
          <Cell label="Автомобільний перевізник" flex={1.2}>
            {ownCar ? own : f.carrier}
          </Cell>
          <Cell label="Водій (ПІБ, № посвідчення)">{list(driver, f.license)}</Cell>
        </Row>
        <Row>
          <Cell label="Вантажовідправник">
            {own}
            {!seller.code && <Gap> {seller.codeLabel} не вказано</Gap>}
          </Cell>
        </Row>
        <Row>
          <Cell label="Вантажоодержувач">{list(doc.buyer.name, buyerCode(doc.buyer))}</Cell>
        </Row>
        <Row>
          <Cell label="Пункт навантаження">{branch.address}</Cell>
          <Cell label="Пункт розвантаження">{f.unloading}</Cell>
        </Row>
        <Row>
          <Cell label="Кількість місць" flex={0.7}>
            {f.seats ? `${f.seats} (${numberWords(f.seats, 'n')})` : ''}
          </Cell>
          <Cell label="масою брутто, т" flex={1.1}>
            {mass && `${mass} (${massWords(f.weight)})`}
          </Cell>
          <Cell label="отримав водій / експедитор" flex={1.3}>
            {list(driver, driver && 'водій')}
          </Cell>
          <Cell label="підпис" flex={0.6} />
        </Row>
        <Row>
          <Cell label="Відомості про транспортний засіб: довжина, м" flex={1.2} />
          <Cell label="ширина, м" flex={0.5} />
          <Cell label="висота, м" flex={0.5} />
          <Cell label="загальна вага з вантажем та маса брутто, т" />
        </Row>
        <Row>
          <Cell label="Усього відпущено на загальну суму" flex={2}>
            {sumWords(total)}
          </Cell>
          <Cell label="у тому числі ПДВ" flex={0.9}>
            {seller.vat ? sumWords(vatOf(total)) : 'без ПДВ'}
          </Cell>
        </Row>
        <Row>
          <Cell label="Супровідні документи на вантаж">{waybillText}</Cell>
        </Row>
        <p className="pf-n">* Заповнюється у випадках, передбачених Положенням про робочий час і час відпочинку водіїв колісних транспортних засобів (наказ Мінтрансзвʼязку від 07.06.2010 № 340).</p>
      </article>
      <article className="pf land pf-rs">
        <h2 className="pf-t c">Відомості про вантаж</h2>
        <table style={{ tableLayout: 'fixed' }}>
          <thead>
            <tr>
              {TTN_COLUMNS.map(([h, width]) => (
                <th key={h} style={{ width, fontSize: 9, lineHeight: '11px' }}>
                  {h}
                </th>
              ))}
            </tr>
            <tr>
              {TTN_COLUMNS.map(([h, , n]) => (
                <th key={h} style={{ fontWeight: 400 }}>
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => {
              const first = i === 0
              return (
                <tr key={i}>
                  <td className="c">{i + 1}</td>
                  <td>
                    {l.name}, {formatInt(l.quantity)} {l.unit}
                  </td>
                  <td />
                  <td />
                  <td />
                  <td className="c">{l.unit}</td>
                  <td className="c">{first && f.seats ? f.seats : ''}</td>
                  <td className="r">{priceText((l.sum ?? 0) - (seller.vat ? vatOf(l.sum ?? 0) : 0), l.quantity)}</td>
                  <td className="r">{moneyText(l.sum ?? 0)}</td>
                  <td className="c">{first ? 'коробка' : ''}</td>
                  <td>{first ? `Накладна № ${waybill?.number ?? f.number}` : ''}</td>
                  <td />
                </tr>
              )
            })}
            <tr style={{ fontWeight: 600 }}>
              <td colSpan={6}>Усього</td>
              <td className="c">{f.seats || ''}</td>
              <td />
              <td className="r">{moneyText(total)}</td>
              <td />
              <td />
              <td className="r">{mass}</td>
            </tr>
          </tbody>
        </table>
        <div className="pf-sg" style={{ marginTop: 14 }}>
          <div>
            Здав (відповідальна особа вантажовідправника)
            <Sign post={seller.signerPost} name={seller.signer} />
          </div>
          <div>
            Прийняв (відповідальна особа вантажоодержувача)
            <Sign />
          </div>
        </div>
        <h2 className="pf-t c" style={{ margin: '18px 0 0' }}>
          Вантажно-розвантажувальні операції
        </h2>
        <table style={{ marginTop: 6 }}>
          <thead>
            <tr>
              <th rowSpan={2} style={{ width: 180 }}>
                Операція
              </th>
              <th rowSpan={2} style={{ width: 120 }}>
                Маса брутто, т
              </th>
              <th colSpan={3}>Час (год, хв)</th>
              <th rowSpan={2}>Підпис відповідальної особи</th>
            </tr>
            <tr>
              {['прибуття', 'вибуття', 'простою'].map((x) => (
                <th key={x} style={{ width: 120 }}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {['Завантаження', 'Розвантаження'].map((x) => (
              <tr key={x} style={{ height: 30 }}>
                <td>{x}</td>
                <td className="r">{mass}</td>
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>
        <p className="pf-n">** Заповнюється у разі перевезення туш, напівтуш, четвертин, відрубів, шматків мʼяса. *** Заповнюється у разі перевезення харчових продуктів, які потребують дотримання температурного режиму.</p>
      </article>
    </>
  )
}

/** «чотирнадцять кілограмів»; grams are left in figures */
function massWords(kg: number): string {
  return Number.isInteger(kg) ? `${numberWords(kg, 'm')} кг` : `${String(kg).replace('.', ',')} кг`
}

// ---------------------------------------------------------------- act of reconciliation

export function ReconSheet({ r, seller, date }: { r: Reconciliation; seller: PrintSeller; date: string }) {
  const add = (k: 'debit' | 'credit') => r.rows.reduce((n, x) => n + x[k], 0)
  const debit = add('debit')
  const credit = add('credit')
  const closing = Math.round((r.opening + debit - credit) * 100) / 100
  const cell = (n: number) => (n ? moneyText(n) : '')
  /** the balance stands on the side of who owes */
  const balance = (title: string, n: number) => (
    <tr style={{ fontWeight: 600 }}>
      <td colSpan={2}>{title}</td>
      <td className="r">{n >= 0 ? moneyText(n) : ''}</td>
      <td className="r">{n < 0 ? moneyText(-n) : ''}</td>
      <td />
      <td />
    </tr>
  )
  const [s, b] = [seller.shortName, r.buyer.shortName]
  const [debtor, creditor] = closing >= 0 ? [b, s] : [s, b]
  return (
    <article className="pf pf-rs">
      <h1 className="pf-t">
        Акт звірки взаєморозрахунків за {dayText(r.from)} – {dayText(r.to)}
      </h1>
      <p style={{ margin: '0 0 12px' }}>
        м. {r.branch.city}, {dayText(date)}. Ми, що підписалися нижче, <b>{seller.fullName}</b>, {sellerCode(seller)}, та <b>{r.buyer.name}</b>
        {r.buyer.code && `, ${buyerCode(r.buyer)}`}, склали цей акт про те, що стан взаємних розрахунків за товар{contractWith(r.buyer, seller.id) && ` за договором № ${contractWith(r.buyer, seller.id)}`} такий:
      </p>
      <table>
        <thead>
          <tr>
            <th colSpan={4}>За даними {s}, грн</th>
            <th colSpan={2}>За даними {b}, грн</th>
          </tr>
          <tr>
            <th style={{ width: 78 }}>Дата</th>
            <th>Документ</th>
            {['Дебет', 'Кредит', 'Дебет', 'Кредит'].map((x, i) => (
              <th key={i} style={{ width: 84 }}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {balance(`Сальдо на ${dayText(r.from)}`, r.opening)}
          {r.rows.map((x, i) => (
            <tr key={i}>
              <td>{dayText(x.date)}</td>
              <td>{x.text}</td>
              <td className="r">{cell(x.debit)}</td>
              <td className="r">{cell(x.credit)}</td>
              <td />
              <td />
            </tr>
          ))}
          <tr style={{ fontWeight: 600 }}>
            <td colSpan={2}>Обороти за період</td>
            <td className="r">{moneyText(debit)}</td>
            <td className="r">{moneyText(credit)}</td>
            <td />
            <td />
          </tr>
          {balance(`Сальдо на ${dayText(r.to)}`, closing)}
        </tbody>
      </table>
      <p className="pf-p">
        За даними {s} станом на {dayText(r.to)}{' '}
        {closing === 0 ? (
          <b>заборгованості немає</b>
        ) : (
          <>
            заборгованість {debtor} на користь {creditor} становить <b>{moneyText(Math.abs(closing))} грн</b> ({sumWords(Math.abs(closing)).toLowerCase()})
          </>
        )}
        .
      </p>
      <div className="pf-sg">
        <div>
          Від {s}
          <Sign post={seller.signerPost} name={seller.signer} />
        </div>
        <div>
          Від {b}
          <Sign />
        </div>
      </div>
    </article>
  )
}

// ---------------------------------------------------------------- label

/** no prices and no client: the parcel is seen by strangers */
export function OrderLabel({ size, number, ttn, lines, page }: { size: LabelSize; number: string; ttn: string | null; lines: PrintLine[]; page: string }) {
  return (
    <div className={`lb ${size} pf-rs`}>
      <div className="lb-n">
        <span>{number}</span>
        <small>{page}</small>
      </div>
      {ttn && (
        <>
          <div className="lb-bc">
            <Barcode digits={ttn} height={size === 's' ? '8.5mm' : '15mm'} />
          </div>
          <div className="lb-tt">ТТН {ttnText(ttn)}</div>
        </>
      )}
      <ul>
        {lines.map((l, i) => (
          <li key={i}>
            <i />
            <span>{l.label}</span>
            <b>
              {formatInt(l.quantity)} {l.unit}
            </b>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------- receipt of 58 mm

const Line = ({ a, b, strong }: { a: ReactNode; b?: ReactNode; strong?: boolean }) => (
  <div className={strong ? 'rc-r b' : 'rc-r'}>
    <span>{a}</span>
    <span>{b}</span>
  </div>
)

function Qr({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: 'M', border: 0 })
  const d = data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join('')
  return (
    <svg className="rc-qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR-код чека">
      <path d={d} fill="#000" />
    </svg>
  )
}

const SERVICE: Partial<Record<ReceiptView['kind'], string>> = { cashIn: 'СЛУЖБОВЕ ВНЕСЕННЯ', cashOut: 'СЛУЖБОВА ВИДАЧА' }

/**
 * Rows of the forms ФКЧ-1 (sale) and ФКЧ-2 (return). Everything comes from the issued receipt, nothing is computed
 * again. MOCK: Вчасно.Каса returns the link for the QR and the fiscal number of the register; until then the QR holds
 * the number, the date and the sum, and the register is shown by its name.
 */
export function ReceiptSheet({ r, seller, branch, change = 0 }: { r: ReceiptView; seller: PrintSeller; branch: PrintBranch; change?: number }) {
  const back = r.kind === 'return'
  const service = SERVICE[r.kind]
  const at = new Date(r.at)
  const id = seller.vat ? seller.vatCode && `ПН ${seller.vatCode}` : seller.code && `ІД ${seller.code}`
  return (
    <div className="rc pf-rs">
      <div className="rc-c">
        {seller.shortName.startsWith('ФОП') ? `ФОП ${seller.fullName.replace('Фізична особа-підприємець ', '')}`.toUpperCase() : seller.shortName}
        <br />
        {branch.name}
        <br />
        {branch.address}
        <br />
        {id || <Gap>{seller.vat ? 'ІПН' : seller.codeLabel} не вказано</Gap>}
      </div>
      <hr />
      {back && (
        <>
          <div className="rc-c">
            <b>ПОВЕРНЕННЯ</b>
            {r.source?.number && (
              <>
                <br />
                до чека № {r.source.number}
              </>
            )}
          </div>
          <hr />
        </>
      )}
      {service ? (
        <Line strong a={service} b={moneyText(r.amount)} />
      ) : (
        <>
          {r.lines.map((l, i) => (
            <div key={i} className="rc-i">
              {formatInt(l.quantity)} х {priceText(l.sum, l.quantity)}
              <Line a={l.name} b={moneyText(l.sum)} />
            </div>
          ))}
          <hr />
          <Line strong a="СУМА" b={moneyText(r.amount)} />
          {r.vat === null ? <Line a="Без ПДВ" /> : <Line a="ПДВ А = 20,00 %" b={moneyText(r.vat)} />}
          <Line a={back ? 'ДО ВИДАЧІ' : 'ДО СПЛАТИ'} b={moneyText(r.amount)} />
          <Line a={r.method === 'cash' ? 'ГОТІВКА, ГРН' : needsReceipt(r.method) ? 'КАРТКА, ГРН' : 'БЕЗГОТІВКОВА, ГРН'} b={moneyText(r.amount + change)} />
          {change > 0 && <Line a="РЕШТА" b={moneyText(change)} />}
        </>
      )}
      <hr />
      <Line a="ЧЕК №" b={r.number} />
      <Line a={formatDate(at)} b={format(at, 'HH:mm:ss')} />
      <Qr text={`${r.number} ${formatDate(at)} ${r.amount.toFixed(2)}`} />
      <div className="rc-c">
        ОНЛАЙН
        <br />
        ПРРО: {r.register}
        <br />
        <b>{service ? 'СЛУЖБОВИЙ ЧЕК' : back ? 'ВИДАТКОВИЙ ЧЕК' : 'ФІСКАЛЬНИЙ ЧЕК'}</b>
        <br />
        Вчасно.Каса
      </div>
      {r.orderNumber && (
        <>
          <hr />
          <div className="rc-c">
            Замовлення {r.orderNumber}
            <br />
            {formatPhone(branch.phone)}
          </div>
        </>
      )}
    </div>
  )
}
