import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react'

import { compile, edit, suggestId, type AdviceOption, type Blueprint, type ClaudeRequest, type ClaudeTask, type Diagnostic, type EditOp, type MoveDirection } from '@blueprint-plan/core'

import type { ClaudeResult, OpenedFile } from '../shared/api'
import { EMPTY_DOC, docReducer, isDirty, type DocAction, type DocState } from './model/document'
import { deleteImpact, findNode, issueCounts, mustCount, newNodeType, selectionAfterDelete, visibleRows } from './model/tree'
import { OPEN_FAILED, SAVE_FAILED, editErrorText } from './text'
import { ClaudeSection, type ClaudeState } from './views/ClaudeSection'
import { AddNode, ConfirmClaude, ConfirmDelete, type AddRequest } from './views/Dialogs'
import { useAdvice } from './useAdvice'
import { AssistantView } from './views/AssistantView'
import { CoverageView, type PlanSource } from './views/CoverageView'
import { Help } from './views/Help'
import { MapView } from './views/MapView'
import { NodeForm, type ApplyResult } from './views/NodeForm'
import { Preview } from './views/Preview'
import { Problems } from './views/Problems'
import { Tree, type AddWhere } from './views/Tree'
import { YamlEditor, type JumpTarget } from './views/YamlEditor'

const api = window.blueprint

type Tab = 'preview' | 'assistant' | 'map' | 'coverage' | 'yaml'
type Message = { tone: 'error' | 'info'; text: string }

/** Una richiesta a Claude in attesa del consenso, o appena partita. */
interface ClaudeAsk {
  task: ClaudeTask
  planText?: string
  missing?: string[]
}

/**
 * Il consenso a mandare testi a Claude si chiede una volta per tipo: il blueprint, e il blueprint con il piano.
 * Chi ha già acconsentito per il piano ha acconsentito anche per il solo blueprint.
 */
const CONSENT_KEY: Record<ClaudeTask, string> = {
  structure: 'blueprint-plan.claude-consent.blueprint',
  plan: 'blueprint-plan.claude-consent.plan',
}
const hasConsent = (task: ClaudeTask) =>
  localStorage.getItem(CONSENT_KEY.plan) === 'yes' || (task === 'structure' && localStorage.getItem(CONSENT_KEY.structure) === 'yes')

/**
 * Vero se il tasto arriva da un campo del form, che ha già il suo Annulla. L'editor YAML no:
 * lì Annulla e Ripeti usano la cronologia dell'app, la stessa dei pulsanti.
 */
function isFormField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

export function App() {
  const [doc, dispatch] = useReducer(docReducer, EMPTY_DOC)
  const [selectedId, setSelectedId] = useState<string>()
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [tab, setTab] = useState<Tab>('preview')
  const [message, setMessage] = useState<Message>()
  const [jump, setJump] = useState<JumpTarget>()
  const [focusTitle, setFocusTitle] = useState(0)
  const [adding, setAdding] = useState<AddWhere>()
  const [deleting, setDeleting] = useState<string>()
  const [saveRequest, setSaveRequest] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const [plan, setPlan] = useState<PlanSource>()
  const [claude, setClaude] = useState<ClaudeState>({ status: 'idle' })
  const [consentFor, setConsentFor] = useState<ClaudeAsk>()
  /** Cresce a ogni richiesta e a ogni annullamento: vale solo la risposta della richiesta più recente. */
  const claudeSeq = useRef(0)

  // Le azioni leggono sempre lo stato più recente, anche da gestori creati prima.
  const docRef = useRef<DocState>(doc)
  docRef.current = doc
  const saving = useRef(false)
  const saveAgain = useRef(false)
  const opening = useRef(false)
  /** Un file chiesto da fuori mentre l'app era occupata: si apre appena finisce. */
  const openRequested = useRef(false)
  const openRequestedLater = useRef<() => void>(() => undefined)

  /**
   * Applica un'azione allo stato e anche al riferimento: chi agisce subito dopo (una modifica che segue,
   * il salvataggio accodato) vede già il risultato, senza aspettare il render.
   */
  const act = useCallback((action: DocAction) => {
    docRef.current = docReducer(docRef.current, action)
    dispatch(action)
  }, [])

  // La digitazione nello YAML resta fluida: la compilazione segue con un attimo di ritardo.
  const text = useDeferredValue(doc.text)
  const compiled = useMemo(() => (doc.file ? compile(text, { lang: 'it', sourcePath: doc.file.name }) : undefined), [text, doc.file])
  // Con lo YAML illeggibile l'albero mostra l'ultima versione valida, in sola lettura.
  // Vale solo per il file che l'ha prodotta: aprirne un altro la azzera.
  const lastGood = useRef<{ path: string; blueprint: Blueprint }>(undefined)
  if (lastGood.current?.path !== doc.file?.path) lastGood.current = undefined
  if (doc.file && compiled?.blueprint) lastGood.current = { path: doc.file.path, blueprint: compiled.blueprint }
  const blueprint = compiled?.blueprint ?? lastGood.current?.blueprint
  // Non dipende dal ritardo della compilazione: disattivare un campo con il focus lo farebbe uscire,
  // applicando la sua bozza. Le modifiche usano comunque il testo più recente (`apply`).
  const editable = compiled?.blueprint !== undefined
  const diagnostics = compiled?.diagnostics ?? []
  const dirty = isDirty(doc)

  // Le proposte dell'assistente seguono il testo come la compilazione; il conteggio va sulla scheda.
  // Calcolate in un worker: su blueprint grandi durano più di un secondo.
  // La risposta di Claude si ricontrolla nel worker a ogni modifica, come le proposte locali:
  // resta applicabile anche dopo altre modifiche, e su blueprint grandi la digitazione non si ferma.
  const claudeOutput = useMemo(() => (claude.status === 'done' ? { output: claude.output } : undefined), [claude])
  const advice = useAdvice(doc.file?.path, text, claudeOutput)
  const adviceRef = useRef(advice)
  adviceRef.current = advice
  const fixCount = advice?.result.advice.filter(a => a.options.length > 0).length ?? 0
  const issues = useMemo(() => issueCounts(diagnostics), [diagnostics])
  const rows = useMemo(() => (blueprint ? visibleRows(blueprint.nodes, collapsed, issues) : []), [blueprint, collapsed, issues])
  const selected = blueprint && selectedId !== undefined ? findNode(blueprint.nodes, selectedId) : undefined
  const selectedRow = rows.find(r => r.node.id === selectedId)

  useEffect(() => api.setDirty(dirty), [dirty])
  useEffect(() => api.onFileEvent(event => dispatch({ type: 'file-event', event })), [])

  useEffect(() => {
    document.title = doc.file ? `${doc.file.name}${dirty ? ' •' : ''} — Blueprint Plan` : 'Blueprint Plan'
  }, [doc.file, dirty])

  // L'avviso «ricaricato dal disco» è solo informativo: sparisce da solo.
  useEffect(() => {
    if (doc.notice?.kind !== 'reloaded') return
    const timer = setTimeout(() => dispatch({ type: 'dismiss-notice' }), 4000)
    return () => clearTimeout(timer)
  }, [doc.notice])

  useEffect(() => {
    if (message?.tone !== 'info') return
    const timer = setTimeout(() => setMessage(undefined), 4000)
    return () => clearTimeout(timer)
  }, [message])

  const loaded = useCallback((file: OpenedFile) => {
    // Le proposte di Claude erano per il file di prima.
    claudeSeq.current += 1
    api.cancelClaude()
    setClaude({ status: 'idle' })
    dispatch({ type: 'opened', file })
    setCollapsed(new Set())
    setTab('preview')
    setMessage(undefined)
    const first = compile(file.text).blueprint?.nodes[0]
    setSelectedId(first?.id)
  }, [])

  useEffect(() => {
    api.openInitial().then(
      file => {
        if (file) loaded(file)
      },
      () => undefined,
    )
  }, [loaded])

  /** Apre il file che `fetch` restituisce, dopo aver chiesto se scartare le modifiche. */
  const openWith = useCallback(
    async (fetch: () => Promise<OpenedFile | null>) => {
      // Durante un salvataggio il suo esito appartiene al file aperto ora: se ne aprirà un altro dopo.
      if (saving.current) {
        setMessage({ tone: 'info', text: 'Salvataggio in corso: riprova tra un attimo.' })
        return
      }
      // Un dialogo alla volta, anche premendo Ctrl+O più volte.
      if (opening.current) return
      opening.current = true
      try {
        if (isDirty(docRef.current) && !(await api.confirmDiscard())) return
        const file = await fetch()
        if (file) loaded(file)
      } catch (err) {
        setMessage({ tone: 'error', text: OPEN_FAILED(errorMessage(err)) })
      } finally {
        opening.current = false
        if (openRequested.current) openRequestedLater.current()
      }
    },
    [loaded],
  )
  const open = useCallback(() => openWith(api.openDialog), [openWith])

  // Un blueprint aperto da fuori (doppio clic) mentre l'app è già aperta. Se l'app sta salvando
  // o aprendo un altro file, la richiesta aspetta che finisca invece di andare persa.
  const openRequestedFile = useCallback(() => {
    if (saving.current || opening.current) {
      openRequested.current = true
      return
    }
    openRequested.current = false
    void openWith(api.openPending)
  }, [openWith])
  openRequestedLater.current = openRequestedFile
  useEffect(() => api.onOpenRequest(openRequestedFile), [openRequestedFile])

  /** Salva il testo attuale. `expectedHash` sostituisce la versione attesa su disco (per sovrascrivere). */
  const save = useCallback(async function save(expectedHash?: string | null): Promise<void> {
    const current = docRef.current
    if (!current.file) return
    // Un salvataggio alla volta: una richiesta arrivata nel frattempo riparte alla fine, con il testo di allora.
    if (saving.current) {
      saveAgain.current = true
      return
    }
    saving.current = true
    const saved = current.text
    try {
      const result = await api.save(saved, expectedHash !== undefined ? expectedHash : (current.diskHash ?? null))
      switch (result.kind) {
        case 'saved':
          act({ type: 'saved', text: saved, hash: result.hash })
          break
        case 'conflict':
          act({ type: 'save-conflict', text: result.text, hash: result.hash })
          break
        case 'missing':
          act({ type: 'save-missing' })
          break
        case 'failed':
          setMessage({ tone: 'error', text: SAVE_FAILED(result.message) })
          break
      }
    } catch (err) {
      setMessage({ tone: 'error', text: SAVE_FAILED(errorMessage(err)) })
    } finally {
      saving.current = false
    }
    if (saveAgain.current) {
      saveAgain.current = false
      if (isDirty(docRef.current)) await save()
    }
    if (openRequested.current && !saving.current) openRequestedLater.current()
  }, [act])

  // Prima di salvare il campo attivo applica la sua bozza (all'uscita dal campo): il salvataggio
  // parte al render successivo, quando il testo comprende già quella modifica.
  const requestSave = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setSaveRequest(n => n + 1)
  }, [])
  useEffect(() => {
    // Senza modifiche non c'è niente da scrivere (un file eliminato conta come modifica).
    if (saveRequest > 0 && isDirty(docRef.current)) void save()
  }, [saveRequest, save])

  const overwrite = () => {
    const notice = docRef.current.notice
    if (notice?.kind !== 'conflict') return
    act({ type: 'keep-mine' })
    void save(notice.hash)
  }

  /** Manda la richiesta a Claude con il testo attuale; la risposta vale solo se il file è ancora lo stesso. */
  const runClaude = useCallback(async (ask: ClaudeAsk) => {
    const file = docRef.current.file?.path
    if (file === undefined) return
    const seq = ++claudeSeq.current
    // I problemi trovati dall'assistente valgono solo se calcolati proprio sul testo che parte.
    const source = docRef.current.text
    const known = adviceRef.current?.text === source ? adviceRef.current.result.advice : []
    const focus = known.filter(a => a.needsClaude).map(a => a.message)
    const request: ClaudeRequest = {
      task: ask.task,
      source,
      focus,
      ...(ask.planText !== undefined ? { planText: ask.planText } : {}),
      ...(ask.missing !== undefined ? { missing: ask.missing } : {}),
    }
    setClaude({ status: 'running', task: ask.task })
    setTab('assistant')
    const result = await api
      .askClaude(request)
      .catch((err: unknown): ClaudeResult => ({ kind: 'error', message: `Claude non ha risposto: ${errorMessage(err)}` }))
    // Una risposta arrivata dopo un annullamento o dopo una richiesta più nuova non vale più.
    if (seq !== claudeSeq.current || docRef.current.file?.path !== file) return
    if (result.kind === 'ok') {
      setClaude({
        status: 'done',
        task: ask.task,
        output: result.output,
        ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}),
        ...(result.seconds !== undefined ? { seconds: result.seconds } : {}),
      })
    } else if (result.kind === 'cancelled') {
      setClaude({ status: 'idle' })
    } else {
      setClaude({ status: 'error', task: ask.task, message: result.message })
    }
  }, [])

  const askClaude = useCallback(
    (ask: ClaudeAsk) => {
      if (hasConsent(ask.task)) void runClaude(ask)
      else setConsentFor(ask)
    },
    [runClaude],
  )

  const copy = useCallback((value: string) => {
    api.copyText(value)
    setMessage({ tone: 'info', text: 'Copiato negli appunti.' })
  }, [])

  /** Applica una modifica del core al testo attuale. */
  const apply = useCallback((op: EditOp): ApplyResult => {
    const result = edit(docRef.current.text, op)
    if (!result.ok) return { ok: false, error: editErrorText(result.error) }
    act({ type: 'edit', text: result.source })
    return { ok: true, id: result.id }
  }, [act])

  /**
   * Applica una correzione dell'assistente come un solo passo annullabile: proprio il risultato
   * mostrato nell'anteprima, e solo se il testo è ancora quello su cui è stata calcolata.
   */
  const applyAdvice = useCallback(
    (option: AdviceOption, basis: string): string | undefined => {
      if (docRef.current.text !== basis) {
        return "Il blueprint è cambiato dopo il calcolo della proposta: l'assistente la sta aggiornando, riprova tra un attimo."
      }
      act({ type: 'edit', text: option.source })
      setMessage({ tone: 'info', text: `Applicata: ${option.label}. Ctrl+Z la annulla.` })
      return undefined
    },
    [act],
  )

  const applyOrReport = (op: EditOp): ApplyResult => {
    const result = apply(op)
    if (!result.ok) setMessage({ tone: 'error', text: result.error })
    return result
  }

  const move = (how: MoveDirection) => {
    if (selectedId === undefined) return
    const result = apply({ kind: 'move', id: selectedId, how })
    if (!result.ok) setMessage({ tone: 'info', text: result.error })
    else if (how === 'indent' && selected) {
      // Il nodo finisce sotto il fratello precedente, che va aperto per mostrarlo.
      const siblings = selected.parent?.children ?? blueprint?.nodes ?? []
      const previous = siblings[siblings.findIndex(n => n.id === selectedId) - 1]
      if (previous) setCollapsed(c => without(c, previous.id))
    }
  }

  const add = (request: AddRequest): string | undefined => {
    const where = adding
    const target = selected?.node
    const node = { type: request.type, title: request.title, ...(request.id === '' ? {} : { id: request.id }) }
    const op: EditOp =
      where === 'child' && target
        ? { kind: 'add', parentId: target.id, node }
        : where === 'sibling' && target
          ? { kind: 'add', afterId: target.id, node }
          : { kind: 'add', node }
    const result = apply(op)
    if (!result.ok) return result.error
    if (where === 'child' && target) setCollapsed(c => without(c, target.id))
    setAdding(undefined)
    setSelectedId(result.id)
    return undefined
  }

  const confirmDelete = () => {
    const id = deleting
    setDeleting(undefined)
    if (id === undefined || !blueprint) return
    const next = selectionAfterDelete(blueprint.nodes, id)
    if (applyOrReport({ kind: 'delete', id }).ok) setSelectedId(next)
  }

  const pick = (d: Diagnostic) => {
    if (d.nodeId !== undefined && blueprint && findNode(blueprint.nodes, d.nodeId)) setSelectedId(d.nodeId)
    else setTab('yaml')
    if (d.line !== undefined) setJump({ line: d.line, column: d.column ?? 1, nonce: Date.now() })
  }

  // Scorciatoie dell'app. Annulla e Ripeti dentro un campo restano quelli del campo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Con una finestra modale aperta valgono solo i suoi tasti.
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'F1') {
        event.preventDefault()
        setHelpOpen(true)
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        requestSave()
      } else if (key === 'o') {
        event.preventDefault()
        void open()
      } else if (!isFormField(event.target) && (key === 'z' || key === 'y')) {
        event.preventDefault()
        dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, requestSave])

  if (!doc.file) {
    return (
      <main className="welcome">
        <div className="welcome-card">
          <h1>Blueprint Plan</h1>
          <p>Apri il file blueprint.yaml del tuo progetto per modificarne i requisiti.</p>
          <p className="muted">
            Se non ce l'hai ancora, crealo in Claude Code con <span className="mono">/blueprint init</span>.
          </p>
          <button type="button" className="button primary" onClick={() => void open()}>
            Apri un blueprint
          </button>
          <p className="muted small">Ctrl+O · F1 per l'aiuto e le scorciatoie</p>
          {message && <p className={`message ${message.tone}`}>{message.text}</p>}
        </div>
        {helpOpen && <Help onClose={() => setHelpOpen(false)} />}
      </main>
    )
  }

  const errors = diagnostics.filter(d => d.severity === 'error').length
  const warnings = diagnostics.length - errors
  const deletingNode = deleting !== undefined && blueprint ? findNode(blueprint.nodes, deleting)?.node : undefined
  const placement =
    adding === 'child' && selected ? `sotto ${selected.node.id}` : adding === 'sibling' && selected ? `dopo ${selected.node.id}` : 'alla radice'

  return (
    <div className="app">
      <header className="topbar">
        <div className="title">
          <strong>Blueprint Plan</strong>
          <span className="file" title={doc.file.path}>
            {doc.file.name}
            {dirty && (
              <span className="dirty" title="Modifiche non salvate">
                {' '}
                •<span className="sr-only">modifiche non salvate</span>
              </span>
            )}
          </span>
        </div>
        <div className="actions">
          <button type="button" className="button" title="Apri un altro blueprint (Ctrl+O)" onClick={() => void open()}>
            Apri
          </button>
          <button type="button" className="button primary" title="Salva (Ctrl+S)" disabled={!dirty} onClick={requestSave}>
            Salva
          </button>
          <button
            type="button"
            className="tool"
            aria-label="Annulla"
            title="Annulla (Ctrl+Z)"
            disabled={doc.past.length === 0}
            onClick={() => dispatch({ type: 'undo' })}
          >
            ↶
          </button>
          <button
            type="button"
            className="tool"
            aria-label="Ripeti"
            title="Ripeti (Ctrl+Y)"
            disabled={doc.future.length === 0}
            onClick={() => dispatch({ type: 'redo' })}
          >
            ↷
          </button>
        </div>
        <button type="button" className="tool help-button" aria-label="Aiuto e scorciatoie" title="Aiuto e scorciatoie (F1)" onClick={() => setHelpOpen(true)}>
          ?
        </button>
        <div className="stats" aria-live="polite">
          <span>{blueprint ? mustCount(blueprint.nodes) : 0} Must</span>
          <span className={errors > 0 ? 'stat-error' : ''}>
            {errors} {errors === 1 ? 'errore' : 'errori'}
          </span>
          <span className={warnings > 0 ? 'stat-warning' : ''}>
            {warnings} {warnings === 1 ? 'avviso' : 'avvisi'}
          </span>
        </div>
      </header>

      <NoticeBar
        doc={doc}
        onTakeDisk={() => dispatch({ type: 'take-disk' })}
        onKeepMine={() => dispatch({ type: 'keep-mine' })}
        onOverwrite={overwrite}
        onSave={requestSave}
        onDismiss={() => dispatch({ type: 'dismiss-notice' })}
      />
      {!editable && compiled && !compiled.blueprint && (
        <div className="notice error" role="alert">
          Lo YAML non si legge: l'albero mostra l'ultima versione valida e non si può modificare. Correggi l'errore nella scheda YAML.
        </div>
      )}

      <div className="workspace">
        <Tree
          rows={rows}
          selectedId={selectedId}
          editable={editable}
          onSelect={setSelectedId}
          onToggle={id => setCollapsed(c => (c.has(id) ? without(c, id) : new Set([...c, id])))}
          onAdd={where => setAdding(where)}
          onMove={move}
          onDelete={() => setDeleting(selectedId)}
          onEdit={() => setFocusTitle(n => n + 1)}
        />

        {selected ? (
          <NodeForm
            key={selectedRow?.key ?? selected.node.id}
            node={selected.node}
            inheritedPriority={selectedRow?.parentPriority ?? selected.parent?.priority ?? 'should'}
            diagnostics={diagnostics.filter(d => d.nodeId === selected.node.id)}
            editable={editable}
            focusTitle={focusTitle}
            onApply={apply}
            onSelect={setSelectedId}
            onDraftsLost={(fields, reason) =>
              setMessage({
                tone: 'info',
                text:
                  reason === 'rejected'
                    ? `Non applicate a ${selected.node.id} le modifiche rifiutate (${fields.join(', ')}): il file è rimasto com'era.`
                    : `${selected.node.id} è cambiato mentre lo modificavi: scartata la modifica in corso (${fields.join(', ')}).`,
              })
            }
          />
        ) : (
          <section className="form-pane empty">
            <p>Seleziona un nodo nell'albero per modificarlo.</p>
          </section>
        )}

        <section className="side">
          <div className="tabs" role="tablist" aria-label="Viste">
            <TabButton id="preview" label="Anteprima" tab={tab} onSelect={setTab} />
            <TabButton id="assistant" label={fixCount > 0 ? `Assistente (${fixCount})` : 'Assistente'} tab={tab} onSelect={setTab} />
            <TabButton id="map" label="Mappa" tab={tab} onSelect={setTab} />
            <TabButton id="coverage" label="Copertura" tab={tab} onSelect={setTab} />
            <TabButton id="yaml" label="YAML" tab={tab} onSelect={setTab} />
          </div>
          <div className={`tab-panel panel-${tab}`} role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'preview' && <Preview markdown={compiled?.markdown} hasErrors={errors > 0} />}
            {tab === 'assistant' &&
              (!compiled?.blueprint ? (
                <p className="empty">Lo YAML non si legge: correggilo per avere i suggerimenti.</p>
              ) : !advice ? (
                <p className="empty" role="status">
                  Controllo di priorità e struttura in corso…
                </p>
              ) : (
                <AssistantView
                  result={advice.result}
                  text={advice.text}
                  updating={advice.updating}
                  editable={editable}
                  onApply={applyAdvice}
                  onSelect={setSelectedId}
                  top={
                    <ClaudeSection
                      state={claude}
                      answer={claude.status === 'done' ? advice.claude : undefined}
                      text={advice.text}
                      updating={advice.updating}
                      editable={editable}
                      current={advice.result}
                      onAsk={task => askClaude({ task })}
                      onCancel={() => {
                        claudeSeq.current += 1
                        api.cancelClaude()
                        setClaude({ status: 'idle' })
                      }}
                      onApply={applyAdvice}
                      onSelect={setSelectedId}
                      onCopy={copy}
                    />
                  }
                />
              ))}
            {tab === 'map' &&
              (blueprint ? (
                <MapView
                  key={doc.file.path}
                  nodes={blueprint.nodes}
                  collapsed={collapsed}
                  issues={issues}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                />
              ) : (
                <p className="empty">Lo YAML non si legge: correggilo per vedere la mappa.</p>
              ))}
            {tab === 'coverage' && (
              <CoverageView
                blueprint={compiled?.blueprint}
                plan={plan}
                onPlan={setPlan}
                onSelect={setSelectedId}
                onAskClaude={(planText, missing) => askClaude({ task: 'plan', planText, missing })}
                claudeBusy={claude.status === 'running'}
              />
            )}
            {tab === 'yaml' && (
              <YamlEditor text={doc.text} jump={jump} onChange={value => dispatch({ type: 'edit', text: value, tag: 'yaml' })} />
            )}
          </div>
        </section>

        <Problems diagnostics={diagnostics} onPick={pick} />
      </div>

      {message && (
        <div className={`toast ${message.tone}`} role={message.tone === 'error' ? 'alert' : 'status'}>
          <span>{message.text}</span>
          <button type="button" className="tool" aria-label="Chiudi il messaggio" title="Chiudi" onClick={() => setMessage(undefined)}>
            ×
          </button>
        </div>
      )}

      {adding !== undefined && (
        <AddNode
          placement={placement}
          initialType={newNodeType(adding, selected?.node)}
          suggestId={title => suggestId(doc.text, title, adding === 'child' ? selected?.node.id : selected?.parent?.id)}
          onAdd={add}
          onCancel={() => setAdding(undefined)}
        />
      )}

      {helpOpen && <Help onClose={() => setHelpOpen(false)} />}

      {consentFor && (
        <ConfirmClaude
          withPlan={consentFor.task === 'plan'}
          onCancel={() => setConsentFor(undefined)}
          onConfirm={() => {
            localStorage.setItem(CONSENT_KEY[consentFor.task], 'yes')
            const ask = consentFor
            setConsentFor(undefined)
            void runClaude(ask)
          }}
        />
      )}

      {deletingNode && blueprint && (
        <ConfirmDelete
          node={deletingNode}
          impact={deleteImpact(blueprint.nodes, deletingNode)}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(undefined)}
        />
      )}
    </div>
  )
}

function without(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!set.has(id)) return set
  const next = new Set(set)
  next.delete(id)
  return next
}

interface TabButtonProps {
  id: Tab
  label: string
  tab: Tab
  onSelect(tab: Tab): void
}

function TabButton({ id, label, tab, onSelect }: TabButtonProps) {
  return (
    <button
      type="button"
      role="tab"
      id={`tab-${id}`}
      aria-selected={tab === id}
      aria-controls={`panel-${id}`}
      className={`tab${tab === id ? ' active' : ''}`}
      onClick={() => onSelect(id)}
    >
      {label}
    </button>
  )
}

interface NoticeBarProps {
  doc: DocState
  onTakeDisk(): void
  onKeepMine(): void
  onOverwrite(): void
  onSave(): void
  onDismiss(): void
}

function NoticeBar({ doc, onTakeDisk, onKeepMine, onOverwrite, onSave, onDismiss }: NoticeBarProps) {
  const { notice } = doc
  const name = doc.file?.name ?? 'Il file'
  if (!notice) return null
  switch (notice.kind) {
    case 'reloaded':
      return (
        <div className="notice info" role="status">
          {name} è cambiato su disco: caricata la versione nuova. Ctrl+Z torna a quella di prima.
        </div>
      )
    case 'changed-on-disk':
      return (
        <div className="notice warning" role="alert">
          <span>{name} è cambiato su disco mentre lo modificavi.</span>
          <button type="button" className="button" onClick={onTakeDisk}>
            Carica la versione su disco
          </button>
          <button type="button" className="button" onClick={onKeepMine}>
            Tieni le mie modifiche
          </button>
        </div>
      )
    case 'conflict':
      return (
        <div className="notice warning" role="alert">
          <span>Non salvato: {name} è cambiato su disco nel frattempo.</span>
          <button type="button" className="button" onClick={onTakeDisk}>
            Carica la versione su disco
          </button>
          <button type="button" className="button danger" onClick={onOverwrite}>
            Sovrascrivi con le mie modifiche
          </button>
        </div>
      )
    case 'removed':
      return (
        <div className="notice warning" role="alert">
          <span>{name} è stato eliminato dal disco. Le modifiche sono ancora qui.</span>
          <button type="button" className="button" onClick={onSave}>
            Salva e ricrea il file
          </button>
          <button type="button" className="tool" aria-label="Chiudi l'avviso" title="Chiudi" onClick={onDismiss}>
            ×
          </button>
        </div>
      )
  }
}
