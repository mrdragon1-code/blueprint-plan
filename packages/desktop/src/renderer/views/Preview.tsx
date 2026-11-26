import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

interface PreviewProps {
  markdown: string | undefined
  /** Vero se il blueprint ha errori: il Markdown non viene generato, come nella mod. */
  hasErrors: boolean
}

const plugins = [remarkGfm]

// I commenti HTML del documento (intestazione e hash della sorgente) servono alla mod, non a chi legge.

/** Il requirements.md che la mod di Claude Code scrive e dà alla Plan Mode, calcolato in memoria. */
export function Preview({ markdown, hasErrors }: PreviewProps) {
  if (markdown === undefined) {
    return (
      <div className="empty">
        <p>{hasErrors ? 'Con degli errori il Markdown non viene generato.' : 'Niente da mostrare.'}</p>
        {hasErrors && <p className="muted">Correggi gli errori nell'elenco dei problemi: l'anteprima si aggiorna da sola.</p>}
      </div>
    )
  }
  return (
    <article className="markdown">
      <Markdown remarkPlugins={plugins} skipHtml>{markdown}</Markdown>
    </article>
  )
}
