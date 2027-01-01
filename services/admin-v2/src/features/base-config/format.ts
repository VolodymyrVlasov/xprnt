/**
 * The base configuration file: a text file of CSV sections («;»), each starts with [НАЗВА] and a row of column names.
 * It fills an empty installation: own companies, the machines of the branch, groups and positions, clients.
 * Calculators are separate `*.xprnt.json` files chosen together with it (features/constructor/transfer).
 */
import { parseCsv } from '@/features/import/file'

export const SECTIONS = ['КОМПАНІЇ', 'НАЦІНКИ', 'ОБЛАДНАННЯ', 'ОПЦІЇ', 'ГРУПИ', 'НОМЕНКЛАТУРА', 'КЛІЄНТИ'] as const
export type SectionName = (typeof SECTIONS)[number]
/** a row by the names of the columns; `line` — its number in the file */
export type Row = { line: number; get: (column: string) => string }
export type Config = Record<SectionName, Row[]>

export class ConfigError extends Error {}

const norm = (s: string) => s.trim().replace(/[ʼ’']/g, '').toLocaleLowerCase('uk')

export function parseConfig(text: string): Config {
  const out = Object.fromEntries(SECTIONS.map((s) => [s, [] as Row[]])) as Config
  let section: SectionName | null = null
  let columns: string[] | null = null
  let found = false
  text
    .replace(/^\uFEFF/, '')
    .split(/\r\n|\r|\n/)
    .forEach((source, i) => {
      const line = source.trim()
      if (!line || line.startsWith('#')) return
      const head = line.match(/^\[(.+?)\][;\s]*$/)
      if (head) {
        const name = SECTIONS.find((s) => s === head[1].trim().toUpperCase())
        if (!name) throw new ConfigError(`Рядок ${i + 1}: невідомий розділ [${head[1]}]`)
        section = name
        columns = null
        found = true
        return
      }
      if (!section) throw new ConfigError('Це не файл конфігурації: немає розділів у квадратних дужках')
      const cells = (parseCsv(source, ';')[0] ?? []).map((c) => c.trim())
      if (!cells.some(Boolean)) return
      if (!columns) {
        columns = cells.map(norm)
        return
      }
      const names = columns
      out[section].push({ line: i + 1, get: (c) => cells[names.indexOf(norm(c))] ?? '' })
    })
  if (!found) throw new ConfigError('Це не файл конфігурації: немає розділів у квадратних дужках')
  return out
}

/** «1 840,50» → 1840.5; empty → null; not a number → NaN */
export function num(s: string): number | null {
  const t = s.replace(/\s/g, '').replace(',', '.')
  return t ? Number(t) : null
}
export const yes = (s: string) => ['так', '+', '1'].includes(s.trim().toLocaleLowerCase('uk'))
/** «a|b|c» */
export const list = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean)

/** a file to start from: one made-up row per section */
export const SAMPLE = `\uFEFF# XPRNT: базова конфігурація. Роздільник «;», дробова частина через кому, рядки з # пропускаються.

[КОМПАНІЇ]
Форма;Назва;Код;Адреса;Група ЄП;ПДВ
ФОП;Прізвище Імʼя По батькові;;м. Київ, вул. Прикладна, 1;2;

[НАЦІНКИ]
Поріг;1;5;10;20;40;50;100;200;400;500;1000
Множник;8;5;4;3;3;2;1,5;1,5;1,5;1,5;1,5
Заокруглення;5;1;1;1;1;1;1;1;1;1;1

[ОБЛАДНАННЯ]
Назва;Коротка назва;Папка;Носій;Мін ширина мм;Мін висота мм;Макс ширина мм;Макс висота мм;Поле мм;Одиниця;Вартість машини;Валюта;Ресурс одиниць;Кліки за довжиною
Принтер;Принтер;Друк;Аркуш;100;148;330;487;4;клік;;EUR;;487=1

[ОПЦІЇ]
Обладнання;Опція;Обовʼязкова;Сторони;Собівартість;Валюта;Множники;Заокруглення
Принтер;CMYK 4+0;;1;0,05;EUR;;

[ГРУПИ]
Папка;Група;Одиниця;Друк;Порізка;Без складу
Матеріали/Папір;Крейдований папір;арк;Принтер=CMYK 4+0;;

[НОМЕНКЛАТУРА]
Група;Найменування;Коротка назва;Артикул;Носій;Собівартість;Валюта;Ширина мм;Висота мм;Довжина рулону м;Залишок
Крейдований папір;Папір 130 г SRA3;Мат 130;;Аркуш;2,10;UAH;320;450;;250

[КЛІЄНТИ]
Контакт;Телефон;Email;Компанія;ЄДРПОУ;IBAN
Іваненко Ірина;+380 50 000 00 00;;;;
`
