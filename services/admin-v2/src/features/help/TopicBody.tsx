import { PHONE_QUERY } from '@/lib/usePhone'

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

const lines = (items: string[]) =>
  items.map((x, i) => (
    <li key={i}>
      <Rich text={x} />
    </li>
  ))

/** a screen of the program; a phone gets the picture of the phone view */
function Shot({ name, alt }: { name: string; alt: string }) {
  const at = `${import.meta.env.BASE_URL}help/${name}`
  return (
    <a href={`${at}.webp`} target="_blank" rel="noreferrer" className="block phone:pointer-events-none">
      <picture>
        <source media={PHONE_QUERY} srcSet={`${at}-phone.webp`} />
        <img src={`${at}.webp`} alt={alt} loading="lazy" className="block h-auto w-full rounded-md border phone:mx-auto phone:max-w-[300px]" />
      </picture>
    </a>
  )
}

export function Topic({ t }: { t: HelpTopic }) {
  return (
    <div className="flex flex-col gap-5">
      {t.intro && <p className="m-0 text-muted-foreground">{t.intro}</p>}
      {t.note && <p className="m-0 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[13px]">{t.note}</p>}
      {t.sections.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h3 className="m-0 text-[15px] font-semibold">{s.h}</h3>
          {s.steps ? (
            <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-5">{lines(s.items)}</ol>
          ) : (
            <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-5">{lines(s.items)}</ul>
          )}
          {s.links?.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="self-start text-[13px]">
              {l.label}
            </a>
          ))}
          {s.shot && <Shot name={s.shot} alt={`${t.title}: ${s.h}`} />}
        </section>
      ))}
    </div>
  )
}
