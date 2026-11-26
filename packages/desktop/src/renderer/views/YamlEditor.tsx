import { yaml } from '@codemirror/lang-yaml'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { useEffect, useRef, useSyncExternalStore } from 'react'

/** Dove portare il cursore: cambia `nonce` per ripetere lo stesso salto. */
export interface JumpTarget {
  line: number
  column: number
  nonce: number
}

interface YamlEditorProps {
  text: string
  jump: JumpTarget | undefined
  onChange(text: string): void
}

const extensions = [yaml(), EditorView.lineWrapping]

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
function useDarkMode(): boolean {
  return useSyncExternalStore(
    notify => {
      darkQuery.addEventListener('change', notify)
      return () => darkQuery.removeEventListener('change', notify)
    },
    () => darkQuery.matches,
  )
}

/** Lo YAML del blueprint, modificabile: serve soprattutto a correggere ciò che l'albero non può mostrare. */
export function YamlEditor({ text, jump, onChange }: YamlEditorProps) {
  const viewRef = useRef<EditorView | null>(null)
  const dark = useDarkMode()

  useEffect(() => {
    const view = viewRef.current
    if (!view || !jump) return
    const { doc } = view.state
    const line = doc.line(Math.min(Math.max(jump.line, 1), doc.lines))
    const pos = Math.min(line.from + Math.max(jump.column - 1, 0), line.to)
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
    view.focus()
  }, [jump])

  return (
    <div className="yaml-editor">
      <CodeMirror
        value={text}
        height="100%"
        theme={dark ? 'dark' : 'light'}
        extensions={extensions}
        indentWithTab
        // Niente cronologia propria: Ctrl+Z e Ctrl+Y passano alla cronologia dell'app.
        basicSetup={{ foldGutter: true, highlightActiveLine: true, history: false, historyKeymap: false }}
        aria-label="YAML del blueprint"
        onCreateEditor={view => {
          viewRef.current = view
        }}
        onChange={onChange}
      />
    </div>
  )
}
