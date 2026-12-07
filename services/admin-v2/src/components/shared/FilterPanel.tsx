import { X } from 'lucide-react'

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'

/**
 * Right panel «Фільтри й налаштування» (logic/02 «Права панель (глобально)»): Sheet 380 px over the content
 * with a blurred overlay; accordion with one open section; sticky footer «Скинути» · «Показати N».
 */
export function FilterPanel({
  context,
  open,
  onOpenChange,
  onReset,
  resetLabel = 'Скинути всі',
  showLabel,
  section,
  onSectionChange,
  defaultSection,
  children,
}: {
  /** journal name above the title */
  context: string
  open: boolean
  onOpenChange: (v: boolean) => void
  onReset: () => void
  resetLabel?: string
  showLabel: string
  /** controlled open section (optional) */
  section?: string
  onSectionChange?: (s: string) => void
  defaultSection?: string
  children: React.ReactNode
}) {
  const controlled = section !== undefined
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" showCloseButton={false} className="w-[380px] gap-0 p-0 sm:max-w-[380px]">
        <div className="flex h-14 flex-none items-center gap-2 border-b pr-3 pl-5">
          <div className="flex min-w-0 flex-1 flex-col">
            <SheetDescription className="text-xs leading-[14px]">{context}</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Фільтри й налаштування</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" aria-label="Закрити панель" onClick={() => onOpenChange(false)}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {controlled ? (
            <Accordion type="single" collapsible value={section} onValueChange={(v) => onSectionChange?.(v)}>
              {children}
            </Accordion>
          ) : (
            <Accordion type="single" collapsible defaultValue={defaultSection}>
              {children}
            </Accordion>
          )}
        </div>
        <div className="flex flex-none items-center justify-end gap-2 border-t px-6 py-4">
          <Button variant="ghost" onClick={onReset}>
            {resetLabel}
          </Button>
          <Button onClick={() => onOpenChange(false)}>{showLabel}</Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** One accordion section: title + changed dot + one-line summary (hidden while open). */
export function FilterSection({
  value,
  title,
  summary,
  changed,
  children,
}: {
  value: string
  title: string
  summary: string
  changed?: boolean
  children: React.ReactNode
}) {
  return (
    <AccordionItem value={value} className="border-b">
      <AccordionTrigger className="group min-h-14 items-center rounded-none px-5 py-2.5 hover:bg-accent hover:no-underline">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1.5">
            <span className="text-sm leading-5 font-medium">{title}</span>
            {changed && <span className="size-1.5 flex-none rounded-full bg-primary" aria-label="змінено" />}
          </span>
          <span className="num truncate text-xs leading-4 font-normal text-muted-foreground group-data-[state=open]:hidden">{summary}</span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-3 px-5 pb-[18px]">{children}</AccordionContent>
    </AccordionItem>
  )
}
