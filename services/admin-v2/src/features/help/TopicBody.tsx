import type { HelpTopic } from './content'

/** «⟦Ctrl⟧ + клік» → text with <kbd> */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(⟦[^⟧]+⟧)/u).map((p, i) =>
        p.startsWith('⟦') ? (
          <kbd key={i} className="mx-0.5 inline-flex h-5 items-center rounded-sm border bg-muted px-1.5 font-mono text-[11px]">
            {p.slice(1, -1)}
          </kbd>
        ) : (
          p
        ),
      )}
    </>
  )
}

export function Topic({ t }: { t: HelpTopic }) {
  return (
    <div className="flex flex-col gap-5">
      {t.intro && <p className="m-0 text-muted-foreground">{t.intro}</p>}
      {t.sections.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h3 className="m-0 text-[15px] font-semibold">{s.h}</h3>
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-5">
            {s.items.map((x, i) => (
              <li key={i}>
                <Rich text={x} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
