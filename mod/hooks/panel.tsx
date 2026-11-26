// Il pannello accanto alla chat: albero del blueprint, dettaglio del nodo scelto, form di modifica.
import { atom, read, update, type EngineInterface, type On } from 'claude-code'

import type { DraftFields, DraftMode, PanelSnapshot } from '../types'
import type { Settings } from './blueprint'
import { deleteImpact, draftOps, findNode, initialFields, issueCounts, viewAfterWrite, visibleRows } from './panel-model'
import { editErrorText, panelText } from './panel-text'
import { EMPTY_SNAPSHOT, type SyncState } from './state'
import { writeBlueprint, type WriteOutcome } from './sync'
import { NODE_TYPES, PRIORITIES, STATUSES, type EditOp } from './vendor/core.js'

export const PANE_ID = 'blueprint'

// Cambia il tag quando cambia la forma di un valore: una ricarica scarta quello vecchio.
// `snapshot` è lo stesso atomo di sync.ts, che lo scrive dopo ogni build.
const snapshot = atom({ plugin: 'blueprint-plan', key: 'snapshot' } as const, EMPTY_SNAPSHOT, { shape: 'snapshot-1' })
const view = atom({ plugin: 'blueprint-plan', key: 'view' } as const, { collapsed: [] }, { shape: 'view-1' })
const draft = atom({ plugin: 'blueprint-plan', key: 'draft' } as const, null, { shape: 'draft-2' })

export async function openPanel($: EngineInterface, settings: Settings) {
  return $.ui.open({ id: PANE_ID, title: panelText(settings.lang).title, focus: true })
}

async function setNotice($: EngineInterface, notice: string | undefined) {
  await update($, view, v => ({ ...v, notice }))
}

/** Premere un nodo lo seleziona; premere quello già scelto (anche solo mostrato come scelto) apre o chiude i suoi figli. */
async function pressNode($: EngineInterface, id: string, isSelected: boolean) {
  await update($, view, v => {
    if (!isSelected) return { ...v, selectedId: id, confirmDeleteId: undefined, notice: undefined }
    const collapsed = v.collapsed.includes(id) ? v.collapsed.filter(c => c !== id) : [...v.collapsed, id]
    return { ...v, collapsed }
  })
}

/** Il messaggio per una scrittura che non è andata a buon fine. */
function failureText(settings: Settings, outcome: Exclude<WriteOutcome, { kind: 'written' }>): string {
  const t = panelText(settings.lang)
  if (outcome.kind === 'conflict') return t.conflict
  if (outcome.kind === 'busy') return t.busy
  return editErrorText(settings.lang, outcome.error)
}

/** Un'azione immediata (priorità, tipo, stato, spostamento, eliminazione) sull'ultima versione letta del file. */
async function applyNow(
  $: EngineInterface,
  settings: Settings,
  sync: SyncState,
  ops: EditOp[],
  done: (outcome: Extract<WriteOutcome, { kind: 'written' }>) => { notice?: string; selectedId?: string; expandId?: string },
) {
  const current = await read($, snapshot)
  let outcome: WriteOutcome
  try {
    outcome = await writeBlueprint($, settings, sync, current.hash, ops)
  } catch (err) {
    await setNotice($, panelText(settings.lang).failed(err instanceof Error ? err.message : String(err)))
    return
  }
  if (outcome.kind !== 'written') {
    await setNotice($, failureText(settings, outcome))
    return
  }
  await showWritten($, settings, outcome, done(outcome))
}

/** Aggiorna la vista dopo una scrittura riuscita, con l'avviso se il Markdown non si è aggiornato. */
async function showWritten(
  $: EngineInterface,
  settings: Settings,
  outcome: Extract<WriteOutcome, { kind: 'written' }>,
  next: { notice?: string; selectedId?: string; expandId?: string },
) {
  const t = panelText(settings.lang)
  const notice = outcome.warning !== undefined ? t.markdownFailed(outcome.warning) : next.notice
  const { nodes } = await read($, snapshot)
  await update($, view, v => viewAfterWrite(v, nodes, { ...next, ...(notice !== undefined ? { notice } : { notice: undefined }) }))
}

async function startDraft($: EngineInterface, mode: DraftMode, targetId: string | undefined) {
  const current = await read($, snapshot)
  const target = findNode(current.nodes, targetId)?.node
  const fields = initialFields(mode, target)
  await update($, draft, () => ({
    mode,
    ...(targetId !== undefined ? { targetId } : {}),
    baseHash: current.hash,
    fields,
    initial: fields,
  }))
  await update($, view, v => ({ ...v, confirmDeleteId: undefined, notice: undefined }))
}

async function setField($: EngineInterface, key: keyof DraftFields, value: string) {
  await update($, draft, d => (d ? { ...d, fields: { ...d.fields, [key]: value } as DraftFields } : d))
}

async function cancelDraft($: EngineInterface) {
  await update($, draft, () => null)
}

/** Salva il form sulla versione del file da cui era partito; se nel frattempo è cambiata, non scrive. */
async function saveDraft($: EngineInterface, settings: Settings, sync: SyncState) {
  const current = await read($, draft)
  if (!current) return
  let outcome: WriteOutcome
  try {
    outcome = await writeBlueprint($, settings, sync, current.baseHash, draftOps(current))
  } catch (err) {
    const error = panelText(settings.lang).failed(err instanceof Error ? err.message : String(err))
    await update($, draft, d => (d ? { ...d, error } : d))
    return
  }
  if (outcome.kind === 'written') {
    await update($, draft, () => null)
    await showWritten($, settings, outcome, { selectedId: outcome.id, notice: panelText(settings.lang).saved(outcome.id) })
    return
  }
  const error = failureText(settings, outcome)
  // Dopo un conflitto il form resta e riparte dalla versione appena ricaricata: un secondo Salva applica le modifiche lì.
  const { hash } = await read($, snapshot)
  await update($, draft, d => (d ? { ...d, error, baseHash: outcome.kind === 'conflict' ? hash : d.baseHash } : d))
}

const PRIORITY_MARK = { must: 'M', should: 'S', could: 'C', wont: 'W' } as const

export function registerPanel(on: On, settings: Settings, sync: SyncState) {
  const t = panelText(settings.lang)

  on('ui.render', { component: 'Pane', requestId: PANE_ID }, async ($, e) => {
    const { Box, Text, Button, Input, Select } = $.ui.resolve(e)
    const snap: PanelSnapshot = await read($, snapshot)
    const v = await read($, view)
    const d = await read($, draft)

    const run = (work: Promise<unknown>) => {
      void work.catch((err: unknown) => $.ui.toast(t.failed(err instanceof Error ? err.message : String(err))))
    }
    const notice = v.notice ? <Text color="warning">{v.notice}</Text> : null

    if (snap.isMissing) {
      return (
        <Box flexDirection="column">
          <Text>{t.missing(settings.source)}</Text>
        </Box>
      )
    }

    const fileIssues = snap.issues.filter(i => i.nodeId === undefined)
    const issueList = (list: typeof snap.issues) =>
      list.map(i => (
        <Text color={i.severity === 'error' ? 'error' : 'warning'}>
          {i.severity === 'error' ? '✖' : '⚠'} {i.line !== undefined ? `${settings.source}:${i.line} ` : ''}
          {i.message}
        </Text>
      ))

    if (!snap.hasTree) {
      return (
        <Box flexDirection="column" gap={1}>
          {notice}
          <Text color="error">{t.broken}</Text>
          <Box flexDirection="column">{issueList(snap.issues)}</Box>
        </Box>
      )
    }

    // Il form di aggiunta o modifica.
    if (d) {
      const fields = d.fields
      const field = (key: keyof DraftFields, label: string, rows = 1, placeholder?: string) => (
        <Input
          key={`field:${key}`}
          label={label}
          value={fields[key]}
          rows={rows}
          {...(placeholder !== undefined ? { placeholder } : {})}
          {...(key === 'title' ? { autoFocus: true as const } : {})}
          onInput={value => run(setField($, key, value))}
          // Invio salva il form solo dai campi su una riga: in quelli su più righe completa il campo.
          onSubmit={value => run(rows > 1 ? setField($, key, value) : setField($, key, value).then(() => saveDraft($, settings, sync)))}
        />
      )
      const heading = t.form[d.mode](d.targetId ?? '')
      return (
        <Box flexDirection="column" gap={1}>
          <Text bold>{heading}</Text>
          {d.error ? <Text color="error">{d.error}</Text> : null}
          {field('title', t.fields.title)}
          {field('id', t.fields.id, 1, t.fields.idPlaceholder)}
          <Select
            key="field:type"
            label={t.fields.type}
            value={fields.type}
            options={NODE_TYPES.map(value => ({ value }))}
            onSelect={value => run(setField($, 'type', value))}
          />
          <Select
            key="field:priority"
            label={t.fields.priority}
            value={fields.priority}
            options={[{ value: 'inherit', label: t.inherited }, ...PRIORITIES.map(value => ({ value }))]}
            onSelect={value => run(setField($, 'priority', value))}
          />
          <Select
            key="field:status"
            label={t.fields.status}
            value={fields.status}
            options={STATUSES.map(value => ({ value }))}
            onSelect={value => run(setField($, 'status', value))}
          />
          {field('description', t.fields.description, 3)}
          {field('acceptance', t.fields.acceptance, 3)}
          {field('depends_on', t.fields.dependsOn)}
          <Box flexDirection="row" gap={2}>
            <Button key="save" variant="primary" onPress={() => run(saveDraft($, settings, sync))}>
              {t.actions.save}
            </Button>
            <Button key="cancel" onPress={() => run(cancelDraft($))}>
              {t.actions.cancel}
            </Button>
          </Box>
        </Box>
      )
    }

    // L'albero, con la selezione su un nodo che esiste ancora.
    const rows = visibleRows(snap.nodes, v.collapsed)
    const selected = findNode(snap.nodes, v.selectedId) ?? findNode(snap.nodes, snap.nodes[0]?.id)
    const counts = issueCounts(snap.issues)
    // Con ID ripetuti nel file (un errore che il validatore segnala) ogni riga ha comunque la sua chiave.
    const seen = new Map<string, number>()
    const tree = rows.map(row => {
      const { node } = row
      const n = (seen.get(node.id) ?? 0) + 1
      seen.set(node.id, n)
      const c = counts.get(node.id)
      const marker = row.hasChildren ? (row.isCollapsed ? '▸' : '▾') : '·'
      const badge = `${c?.errors ? ` ✖${c.errors}` : ''}${c?.warnings ? ` ⚠${c.warnings}` : ''}`
      const isSelected = node.id === selected?.node.id
      return (
        <Button key={n === 1 ? `node:${node.id}` : `node:${node.id}#${n}`} plain dimColor={!isSelected} onPress={() => run(pressNode($, node.id, isSelected))}>
          {`${isSelected ? '›' : ' '}${'  '.repeat(row.depth)}${marker} ${PRIORITY_MARK[node.priority]} ${node.id}  ${node.title}${badge}`}
        </Button>
      )
    })

    const rootButton = (
      <Button key="add-root" hotkey="n" onPress={() => run(startDraft($, 'add-root', undefined))}>
        {t.actions.root}
      </Button>
    )

    if (!selected) {
      return (
        <Box flexDirection="column" gap={1}>
          {notice}
          <Text dimColor>{t.empty}</Text>
          {rootButton}
          {fileIssues.length > 0 ? <Box flexDirection="column">{issueList(fileIssues)}</Box> : null}
        </Box>
      )
    }

    const node = selected.node
    const id = node.id
    const nodeIssues = snap.issues.filter(i => i.nodeId === id)
    const siblings = selected.parent?.children ?? snap.nodes
    // Indentando, il nodo finisce sotto il fratello precedente: lo si apre, così il nodo resta visibile.
    const previousSibling = siblings[siblings.findIndex(s => s.id === id) - 1]?.id
    const move = (how: 'up' | 'down' | 'indent' | 'outdent') =>
      run(
        applyNow($, settings, sync, [{ kind: 'move', id, how }], () =>
          how === 'indent' && previousSibling !== undefined ? { expandId: previousSibling } : {},
        ),
      )
    const patch = (p: Parameters<typeof applyPatchOp>[1]) =>
      run(applyNow($, settings, sync, [applyPatchOp(id, p)], () => ({})))

    let detail
    if (v.confirmDeleteId === id) {
      const impact = deleteImpact(snap.nodes, node)
      const nextSelected = selected.parent?.id
      detail = (
        <Box flexDirection="column" gap={1}>
          <Text color="warning">{t.confirmDelete(id, impact.nodes, impact.references)}</Text>
          <Box flexDirection="row" gap={2}>
            <Button
              key="confirm-delete"
              hotkey="y"
              variant="primary"
              onPress={() =>
                run(
                  applyNow($, settings, sync, [{ kind: 'delete', id }], outcome => ({
                    notice: t.deleted(id, outcome.changes.removed.length, outcome.changes.references),
                    ...(nextSelected !== undefined ? { selectedId: nextSelected } : {}),
                  })),
                )
              }
            >
              {t.actions.confirmDelete}
            </Button>
            <Button key="cancel-delete" hotkey="n" onPress={() => run(update($, view, s => ({ ...s, confirmDeleteId: undefined })))}>
              {t.actions.cancel}
            </Button>
          </Box>
        </Box>
      )
    } else {
      detail = (
        <Box flexDirection="column" gap={1}>
          <Text bold>
            {id} — {node.title}
          </Text>
          {node.description ? <Text dimColor>{node.description}</Text> : null}
          {nodeIssues.length > 0 ? <Box flexDirection="column">{issueList(nodeIssues)}</Box> : null}
          <Box flexDirection="row" gap={2} flexWrap="wrap">
            <Select
              key="detail:priority"
              label={t.fields.priority}
              value={node.priorityDeclared ? node.priority : 'inherit'}
              options={[{ value: 'inherit', label: `${t.inherited} (${node.priority})` }, ...PRIORITIES.map(value => ({ value }))]}
              onSelect={value => patch({ priority: value === 'inherit' ? null : (value as (typeof PRIORITIES)[number]) })}
            />
            <Select
              key="detail:type"
              label={t.fields.type}
              value={node.type}
              options={NODE_TYPES.map(value => ({ value }))}
              onSelect={value => patch({ type: value as (typeof NODE_TYPES)[number] })}
            />
            <Select
              key="detail:status"
              label={t.fields.status}
              value={node.status}
              options={STATUSES.map(value => ({ value }))}
              onSelect={value => patch({ status: value as (typeof STATUSES)[number] })}
            />
          </Box>
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            <Button key="edit" hotkey="e" onPress={() => run(startDraft($, 'edit', id))}>
              {t.actions.edit}
            </Button>
            <Button key="add-sibling" hotkey="a" onPress={() => run(startDraft($, 'add-sibling', id))}>
              {t.actions.sibling}
            </Button>
            <Button key="add-child" hotkey="c" onPress={() => run(startDraft($, 'add-child', id))}>
              {t.actions.child}
            </Button>
            <Button key="move-up" hotkey="u" onPress={() => move('up')}>
              {t.actions.up}
            </Button>
            <Button key="move-down" hotkey="j" onPress={() => move('down')}>
              {t.actions.down}
            </Button>
            <Button key="move-indent" hotkey="i" onPress={() => move('indent')}>
              {t.actions.indent}
            </Button>
            <Button key="move-outdent" hotkey="o" onPress={() => move('outdent')}>
              {t.actions.outdent}
            </Button>
            <Button key="delete" hotkey="x" onPress={() => run(update($, view, s => ({ ...s, confirmDeleteId: id, notice: undefined })))}>
              {t.actions.delete}
            </Button>
            {rootButton}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1}>
        {notice}
        <Box flexDirection="column">{tree}</Box>
        {detail}
        {fileIssues.length > 0 ? (
          <Box flexDirection="column">
            <Text bold>{t.fileIssues}</Text>
            {issueList(fileIssues)}
          </Box>
        ) : null}
      </Box>
    )
  })
}

/** Un `update` con la patch data, per i Select del dettaglio. */
function applyPatchOp(id: string, patch: Extract<EditOp, { kind: 'update' }>['patch']): EditOp {
  return { kind: 'update', id, patch }
}
