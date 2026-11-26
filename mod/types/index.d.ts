// Contratto dello stato della mod in $.state: cosa il pannello disegna e cosa la persona sta modificando.
// Il validatore lo vuole autosufficiente (nessun import): i tipi del nodo ricalcano quelli del core.

export type NodeType = 'epic' | 'feature' | 'requirement' | 'constraint' | 'decision' | 'question'
export type Priority = 'must' | 'should' | 'could' | 'wont'
export type Status = 'idea' | 'agreed' | 'done'

/** Un nodo come il core lo normalizza (`BlueprintNode`). */
export type PanelNode = {
  id: string
  type: NodeType
  title: string
  priority: Priority
  priorityDeclared: boolean
  rank?: number
  description?: string
  acceptance: string[]
  depends_on: string[]
  status: Status
  children: PanelNode[]
}

/** Un problema del validatore come il pannello lo mostra. */
export type PanelIssue = {
  severity: 'error' | 'warning'
  message: string
  nodeId?: string
  line?: number
}

/** L'ultima build vista: l'albero, i problemi e l'hash del sorgente da cui vengono. */
export type PanelSnapshot = {
  /** Hash del sorgente; vuoto se il file manca. */
  hash: string
  isMissing: boolean
  /** Vero se il file è stato letto come albero (nessun errore di struttura). */
  hasTree: boolean
  nodes: PanelNode[]
  issues: PanelIssue[]
}

/** Stato di navigazione del pannello. */
export type PanelView = {
  selectedId?: string
  collapsed: string[]
  /** ID del nodo di cui si sta chiedendo conferma dell'eliminazione. */
  confirmDeleteId?: string
  notice?: string
}

/** I campi del form, come testo: acceptance una per riga, depends_on separati da virgola. */
export type DraftFields = {
  id: string
  title: string
  type: NodeType
  /** `inherit` toglie la priorità dichiarata. */
  priority: Priority | 'inherit'
  status: Status
  description: string
  acceptance: string
  depends_on: string
}

export type DraftMode = 'edit' | 'add-child' | 'add-sibling' | 'add-root'

/** Il form aperto: su quale nodo, partendo da quale versione del file. */
export type PanelDraft = {
  mode: DraftMode
  targetId?: string
  baseHash: string
  fields: DraftFields
  /** I campi come erano all'apertura: si salvano solo quelli che la persona ha cambiato. */
  initial: DraftFields
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    'blueprint-plan': {
      snapshot: Shaped<PanelSnapshot>
      view: Shaped<PanelView>
      draft: Shaped<PanelDraft | null>
    }
  }
}
