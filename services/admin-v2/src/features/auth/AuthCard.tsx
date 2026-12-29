import { Button } from '@/components/ui/button'

/** The login card with one message or a short form (Emp-Access-States): the title, the body, the button at the bottom. */
export function AuthCard({ title, subtitle, children, action, titleAs: Title = 'h1' }: { title: string; subtitle?: string; children?: React.ReactNode; action: { label: string; disabled?: boolean; busy?: boolean; run: () => void }; titleAs?: 'h1' | 'h2' }) {
  return (
    <section aria-label={title} className="flex h-[400px] w-[380px] max-w-full flex-none flex-col gap-6 rounded-lg border bg-card p-6 text-card-foreground shadow-xs">
      <div className="flex flex-none flex-col gap-1">
        <Title className="m-0 text-xl leading-7 font-semibold tracking-[-0.01em]">{title}</Title>
        {subtitle && <p className="m-0 text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
      <Button className="mt-auto w-full" disabled={action.disabled || action.busy} aria-busy={action.busy || undefined} onClick={action.run}>
        {action.label}
      </Button>
    </section>
  )
}
