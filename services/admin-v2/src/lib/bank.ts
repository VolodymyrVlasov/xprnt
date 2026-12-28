/** Bank by the МФО inside of an IBAN. */
const BANK_BY_MFO: Record<string, string> = { '305299': 'ПриватБанк', '322001': 'monobank', '300335': 'Райффайзен Банк', '380805': 'Райффайзен Банк', '300465': 'Ощадбанк', '322313': 'Укрсиббанк' }
export const bankOf = (iban: string) => BANK_BY_MFO[iban.replace(/\s/g, '').slice(4, 10)] ?? null
