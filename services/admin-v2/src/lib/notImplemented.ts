import { toast } from 'sonner'

/** Every visible button outside the prototype scope calls this. */
export function notImplemented(what?: string) {
  toast('Буде в наступних етапах', {
    id: 'not-implemented',
    description: what,
  })
}
