/**
 * The code editor of «Розрахунок» (CodeMirror 6, loaded lazily with this module):
 * line numbers, highlighting, the grey value of each executed line on the right, the error line with
 * its message under it, completion of variables, methods, result fields and extras (typing / Ctrl+Space).
 */
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { EditorState, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, highlightActiveLineGutter, keymap, lineNumbers, MatchDecorator, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { useEffect, useImperativeHandle, useRef } from 'react'

export interface CodeHint {
  label: string
  /** «змінна», «метод», «поле result», «номенклатура» */
  type: 'variable' | 'function' | 'property' | 'constant'
  detail?: string
  info?: string
  /** text to insert (methods: with the parentheses) */
  apply?: string
}

export interface CodeEditorHandle {
  /** put text at the cursor (Довідник) */
  insert: (text: string) => void
  /** scroll to a line and put the cursor there */
  goto: (line: number) => void
}

export interface CodeEditorProps {
  value: string
  onChange: (code: string) => void
  /** line → grey text on the right */
  values: Record<number, string>
  error: { line: number; message: string } | null
  hints: CodeHint[]
  /** fields of result (after «result.») */
  resultFields: string[]
  /** names highlighted as inputs */
  inputNames: string[]
  ref?: React.Ref<CodeEditorHandle>
}

// ---------------------------------------------------------------- decorations: values and the error

const setMarks = StateEffect.define<{ values: Record<number, string>; error: { line: number; message: string } | null }>()

class ValueWidget extends WidgetType {
  readonly text: string
  constructor(text: string) {
    super()
    this.text = text
  }
  eq(o: ValueWidget) {
    return o.text === this.text
  }
  toDOM() {
    const s = document.createElement('span')
    s.className = 'cm-value'
    s.textContent = this.text
    return s
  }
}

class ErrorWidget extends WidgetType {
  readonly message: string
  constructor(message: string) {
    super()
    this.message = message
  }
  eq(o: ErrorWidget) {
    return o.message === this.message
  }
  toDOM() {
    const d = document.createElement('div')
    d.className = 'cm-error-msg'
    d.setAttribute('role', 'alert')
    d.textContent = this.message
    return d
  }
}

function build(state: EditorState, values: Record<number, string>, error: { line: number; message: string } | null): DecorationSet {
  const b = new RangeSetBuilder<Decoration>()
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    if (error?.line === n) b.add(line.from, line.from, Decoration.line({ class: 'cm-error-line' }))
    const v = values[n]
    if (v !== undefined && error?.line !== n) b.add(line.to, line.to, Decoration.widget({ widget: new ValueWidget(v), side: 1 }))
    if (error?.line === n) b.add(line.to, line.to, Decoration.widget({ widget: new ErrorWidget(error.message), side: 2, block: true }))
  }
  return b.finish()
}

const marks = StateField.define<{ values: Record<number, string>; error: { line: number; message: string } | null; deco: DecorationSet }>({
  create: (state) => ({ values: {}, error: null, deco: build(state, {}, null) }),
  update(v, tr) {
    let next = v
    for (const e of tr.effects) if (e.is(setMarks)) next = { ...e.value, deco: build(tr.state, e.value.values, e.value.error) }
    // while typing the old values stay on their lines until the next preview
    if (next === v && tr.docChanged) next = { ...v, deco: v.deco.map(tr.changes) }
    return next
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
})

function inputHighlighter(names: string[]): Extension {
  if (!names.length) return []
  const re = new RegExp(`(?<![\\w.$])(${names.map((n) => n.replace(/[$]/g, '\\$')).join('|')})(?![\\w$])`, 'g')
  const md = new MatchDecorator({ regexp: re, decoration: Decoration.mark({ class: 'cm-input-var' }) })
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = md.createDeco(view)
      }
      update(u: ViewUpdate) {
        this.decorations = md.updateDeco(u, this.decorations)
      }
    },
    { decorations: (v) => v.decorations },
  )
}

// ---------------------------------------------------------------- theme

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.operatorKeyword, t.moduleKeyword], color: 'var(--primary)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--destructive)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--success)' },
  { tag: [t.lineComment, t.blockComment, t.comment], color: 'var(--muted-foreground)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--primary)' },
  { tag: [t.propertyName], color: 'var(--foreground)' },
])

const theme = EditorView.theme({
  '&': { fontSize: '13px', height: '100%', backgroundColor: 'transparent', color: 'var(--foreground)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '20px', overflow: 'auto' },
  '.cm-content': { padding: '8px 0', caretColor: 'var(--foreground)' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'var(--muted-foreground)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px', minWidth: '40px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--foreground)' },
  '.cm-line': { position: 'relative', paddingRight: '140px', paddingLeft: '2px' },
  '.cm-value': { position: 'absolute', right: '14px', color: 'var(--muted-foreground)', whiteSpace: 'pre', pointerEvents: 'none', fontSize: '12px' },
  '.cm-error-line': { backgroundColor: 'color-mix(in oklch, var(--destructive) 12%, transparent)' },
  '.cm-error-msg': {
    backgroundColor: 'color-mix(in oklch, var(--destructive) 12%, transparent)',
    color: 'var(--destructive)',
    fontFamily: 'var(--font-sans)',
    fontSize: '12px',
    padding: '2px 14px 6px 24px',
    position: 'relative',
  },
  '.cm-error-msg::before': { content: '"!"', position: 'absolute', left: '6px', top: '2px', width: '13px', height: '13px', border: '1.5px solid currentColor', borderRadius: '50%', fontSize: '9px', lineHeight: '11px', textAlign: 'center', fontWeight: '700' },
  '.cm-input-var': { color: 'oklch(0.55 0.12 230)' },
  '.cm-tooltip': { border: '1px solid var(--border)', backgroundColor: 'var(--popover)', borderRadius: '8px', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--accent)', color: 'var(--foreground)' },
  '.cm-completionDetail': { color: 'var(--muted-foreground)', fontStyle: 'normal', marginLeft: '8px' },
  '.cm-completionInfo': { padding: '6px 10px', fontFamily: 'var(--font-sans)', fontSize: '12px' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in oklch, var(--primary) 20%, transparent) !important' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in oklch, var(--primary) 16%, transparent)', outline: 'none' },
})

// ---------------------------------------------------------------- completion

function completions(getHints: () => CodeHint[], getFields: () => string[]) {
  return (ctx: CompletionContext) => {
    const member = ctx.matchBefore(/result\.\w*/)
    if (member) {
      const from = member.from + 'result.'.length
      return { from, options: getFields().map((f): Completion => ({ label: f, type: 'property', detail: 'поле result' })), validFor: /^\w*$/ }
    }
    const word = ctx.matchBefore(/[\w$.]+/)
    if (!word && !ctx.explicit) return null
    if (word && word.text.includes('.') && !word.text.startsWith('Math.')) return null
    const from = word ? word.from : ctx.pos
    if (word && word.text.length < 1 && !ctx.explicit) return null
    return {
      from,
      options: getHints().map((h): Completion => ({ label: h.label, type: h.type, detail: h.detail, info: h.info, apply: h.apply })),
      validFor: /^[\w$.]*$/,
    }
  }
}

// ---------------------------------------------------------------- component

export default function CodeEditor({ value, onChange, values, error, hints, resultFields, inputNames, ref }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef({ onChange, hints, resultFields })
  useEffect(() => {
    latest.current = { onChange, hints, resultFields }
  })
  const inputsKey = inputNames.join(',')

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          javascript(),
          syntaxHighlighting(highlight),
          theme,
          EditorView.lineWrapping,
          EditorState.tabSize.of(2),
          marks,
          inputHighlighter(inputsKey ? inputsKey.split(',') : []),
          autocompletion({ override: [completions(() => latest.current.hints, () => latest.current.resultFields)], activateOnTyping: true, icons: false }),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...completionKeymap, indentWithTab]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) latest.current.onChange(u.state.doc.toString())
          }),
          EditorView.contentAttributes.of({ 'aria-label': 'Код розрахунку' }),
        ],
      }),
    })
    view.current = v
    return () => {
      v.destroy()
      view.current = null
    }
    // the document is synced below; recreate only when the input names change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputsKey])

  // outside changes of the code (restore default, template change)
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of({ values, error }) })
  }, [values, error, inputsKey])

  useImperativeHandle(ref, () => ({
    insert: (text) => {
      const v = view.current
      if (!v) return
      const { from, to } = v.state.selection.main
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true })
      v.focus()
    },
    goto: (line) => {
      const v = view.current
      if (!v) return
      const l = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)))
      v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) })
      v.focus()
    },
  }))

  return <div ref={host} className="h-full min-h-0" />
}
