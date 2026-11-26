// Differenze riga per riga tra due versioni dello YAML, per l'anteprima delle correzioni.

export interface DiffLine {
  kind: 'same' | 'added' | 'removed'
  text: string
}

/** Una parte modificata con qualche riga intorno; `skipped` sono le righe uguali omesse prima. */
export interface DiffHunk {
  skipped: number
  lines: DiffLine[]
}

/** Oltre questa dimensione (righe × righe) il confronto completo costa troppo: si mostra tutto sostituito. */
const MAX_CELLS = 4_000_000

/** Le righe di `before` e `after` allineate con la sottosequenza comune più lunga. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.replace(/\r\n/g, '\n').split('\n')
  const b = after.replace(/\r\n/g, '\n').split('\n')
  // Le righe uguali in testa e in coda non servono al confronto.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const head = a.slice(0, start).map(text => ({ kind: 'same' as const, text }))
  const tail = a.slice(endA).map(text => ({ kind: 'same' as const, text }))
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)

  if (midA.length * midB.length > MAX_CELLS) {
    return [
      ...head,
      ...midA.map(text => ({ kind: 'removed' as const, text })),
      ...midB.map(text => ({ kind: 'added' as const, text })),
      ...tail,
    ]
  }

  // lcs[i][j]: lunghezza della sottosequenza comune tra midA[i..] e midB[j..].
  const lcs = Array.from({ length: midA.length + 1 }, () => new Array<number>(midB.length + 1).fill(0))
  for (let i = midA.length - 1; i >= 0; i--) {
    for (let j = midB.length - 1; j >= 0; j--) {
      lcs[i]![j] = midA[i] === midB[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const middle: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < midA.length || j < midB.length) {
    if (i < midA.length && j < midB.length && midA[i] === midB[j]) {
      middle.push({ kind: 'same', text: midA[i]! })
      i++
      j++
    } else if (i < midA.length && (j === midB.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      // A parità la riga tolta viene prima di quella che la sostituisce.
      middle.push({ kind: 'removed', text: midA[i]! })
      i++
    } else {
      middle.push({ kind: 'added', text: midB[j]! })
      j++
    }
  }
  return [...head, ...middle, ...tail]
}

/** Solo le parti cambiate, ciascuna con `context` righe uguali prima e dopo. */
export function diffHunks(before: string, after: string, context = 2): DiffHunk[] {
  const lines = diffLines(before, after)
  const changed = lines.map((l, i) => (l.kind === 'same' ? -1 : i)).filter(i => i >= 0)
  const hunks: DiffHunk[] = []
  let shown = 0
  let k = 0
  while (k < changed.length) {
    const from = Math.max(changed[k]! - context, shown)
    let to = changed[k]! + context
    // Le modifiche vicine finiscono nella stessa parte.
    while (k + 1 < changed.length && changed[k + 1]! - context <= to + 1) {
      k++
      to = changed[k]! + context
    }
    to = Math.min(to, lines.length - 1)
    hunks.push({ skipped: from - shown, lines: lines.slice(from, to + 1) })
    shown = to + 1
    k++
  }
  return hunks
}
