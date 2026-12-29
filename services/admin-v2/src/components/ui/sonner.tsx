import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert } from 'lucide-react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'

import { useUiStore } from '@/lib/uiStore'

/** shadcn Sonner wired to the app theme store (instead of next-themes). */
const Toaster = (props: ToasterProps) => {
  const theme = useUiStore((s) => s.theme)

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      offset={{ right: 48, bottom: 24 }}
      // above the bottom bar of the phone
      mobileOffset={{ left: 12, right: 12, bottom: 76 }}
      gap={8}
      // a countdown must not hide behind a newer toast
      expand
      icons={{
        success: <CircleCheck className="size-4 text-success" />,
        info: <Info className="size-4 text-info" />,
        warning: <TriangleAlert className="size-4 text-warning" />,
        error: <CircleAlert className="size-4 text-destructive" />,
        loading: <LoaderCircle className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
          '--width': '380px',
        } as React.CSSProperties
      }
      toastOptions={{ classNames: { description: '!text-muted-foreground' } }}
      {...props}
    />
  )
}

export { Toaster }
