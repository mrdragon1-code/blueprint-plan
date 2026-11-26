// Testi del pannello, in italiano e in inglese.
import type { EditError, Lang } from './vendor/core.js'

const PANEL = {
  it: {
    title: 'Blueprint',
    opened: 'Pannello Blueprint aperto.',
    missing: (source: string) => `Nessun blueprint in ${source}. Crea il file (vedi la cartella examples/) e il pannello lo mostrerà.`,
    broken: 'Il file ha errori di struttura: correggili nello YAML per poterlo modificare da qui.',
    empty: 'Il blueprint non ha ancora nodi.',
    inherited: 'ereditata',
    fileIssues: 'Problemi nel file',
    actions: {
      edit: 'Modifica',
      sibling: 'Fratello',
      child: 'Figlio',
      root: 'Nuovo nodo radice',
      up: 'Su',
      down: 'Giù',
      indent: 'Dentro',
      outdent: 'Fuori',
      delete: 'Elimina',
      save: 'Salva',
      cancel: 'Annulla',
      confirmDelete: 'Sì, elimina',
    },
    fields: {
      id: 'ID',
      idPlaceholder: 'automatico dal titolo',
      title: 'Titolo',
      type: 'Tipo',
      priority: 'Priorità',
      status: 'Stato',
      description: 'Descrizione',
      acceptance: 'Criteri di accettazione (uno per riga)',
      dependsOn: 'Dipende da (ID separati da virgola)',
    },
    form: {
      edit: (id: string) => `Modifica ${id}`,
      'add-child': (id: string) => `Nuovo figlio di ${id}`,
      'add-sibling': (id: string) => `Nuovo nodo dopo ${id}`,
      'add-root': () => 'Nuovo nodo radice',
    },
    confirmDelete: (id: string, nodes: number, references: number) =>
      `Eliminare ${id}? Verranno tolti ${nodes} ${nodes === 1 ? 'nodo' : 'nodi'} e ${references} ${references === 1 ? 'riferimento' : 'riferimenti'} in depends_on. I commenti YAML dentro questo ramo andranno persi.`,
    saved: (id: string) => `Salvato ${id}.`,
    deleted: (id: string, nodes: number, references: number) =>
      `Eliminato ${id}: ${nodes} ${nodes === 1 ? 'nodo' : 'nodi'}, ${references} ${references === 1 ? 'riferimento ripulito' : 'riferimenti ripuliti'}.`,
    conflict: 'Il file è cambiato su disco: ho ricaricato il blueprint. Controlla e riprova.',
    busy: "Un'altra modifica è in corso: riprova tra un attimo.",
    failed: (reason: string) => `Non sono riuscito a scrivere il blueprint: ${reason}`,
    markdownFailed: (reason: string) => `Blueprint salvato, ma il Markdown non è stato aggiornato: ${reason}`,
    errors: {
      unparseable: () => 'Il file YAML non è leggibile: correggilo a mano.',
      'not-found': (s: string) => `Il nodo ${s} non esiste più.`,
      'ambiguous-id': (s: string) => `L'ID ${s} compare più volte nel file: correggilo nello YAML.`,
      'invalid-id': (s: string) => `ID non valido: ${s}. Deve iniziare con una lettera e contenere solo lettere, cifre, "_", "-" o ".".`,
      'duplicate-id': (s: string) => `L'ID ${s} esiste già.`,
      'unknown-dependency': (s: string) => `Dipendenza sconosciuta: ${s}.`,
      'invalid-value': (s: string) => `Valore non valido per ${s}.`,
      'at-edge': () => 'Il nodo non si può spostare in quella direzione.',
    },
  },
  en: {
    title: 'Blueprint',
    opened: 'Blueprint panel opened.',
    missing: (source: string) => `No blueprint at ${source}. Create the file (see the examples/ folder) and the panel will show it.`,
    broken: 'The file has structural errors: fix them in the YAML to edit it from here.',
    empty: 'The blueprint has no nodes yet.',
    inherited: 'inherited',
    fileIssues: 'Problems in the file',
    actions: {
      edit: 'Edit',
      sibling: 'Sibling',
      child: 'Child',
      root: 'New root node',
      up: 'Up',
      down: 'Down',
      indent: 'Indent',
      outdent: 'Outdent',
      delete: 'Delete',
      save: 'Save',
      cancel: 'Cancel',
      confirmDelete: 'Yes, delete',
    },
    fields: {
      id: 'ID',
      idPlaceholder: 'automatic from the title',
      title: 'Title',
      type: 'Type',
      priority: 'Priority',
      status: 'Status',
      description: 'Description',
      acceptance: 'Acceptance criteria (one per line)',
      dependsOn: 'Depends on (comma-separated IDs)',
    },
    form: {
      edit: (id: string) => `Edit ${id}`,
      'add-child': (id: string) => `New child of ${id}`,
      'add-sibling': (id: string) => `New node after ${id}`,
      'add-root': () => 'New root node',
    },
    confirmDelete: (id: string, nodes: number, references: number) =>
      `Delete ${id}? This removes ${nodes} ${nodes === 1 ? 'node' : 'nodes'} and ${references} depends_on ${references === 1 ? 'reference' : 'references'}. YAML comments inside this branch will be lost.`,
    saved: (id: string) => `Saved ${id}.`,
    deleted: (id: string, nodes: number, references: number) =>
      `Deleted ${id}: ${nodes} ${nodes === 1 ? 'node' : 'nodes'}, ${references} ${references === 1 ? 'reference' : 'references'} cleaned up.`,
    conflict: 'The file changed on disk: the blueprint was reloaded. Check and try again.',
    busy: 'Another change is in progress: try again in a moment.',
    failed: (reason: string) => `Could not write the blueprint: ${reason}`,
    markdownFailed: (reason: string) => `Blueprint saved, but the Markdown was not updated: ${reason}`,
    errors: {
      unparseable: () => 'The YAML file cannot be read: fix it by hand.',
      'not-found': (s: string) => `Node ${s} no longer exists.`,
      'ambiguous-id': (s: string) => `ID ${s} appears more than once in the file: fix it in the YAML.`,
      'invalid-id': (s: string) => `Invalid ID: ${s}. It must start with a letter and contain only letters, digits, "_", "-" or ".".`,
      'duplicate-id': (s: string) => `ID ${s} already exists.`,
      'unknown-dependency': (s: string) => `Unknown dependency: ${s}.`,
      'invalid-value': (s: string) => `Invalid value for ${s}.`,
      'at-edge': () => 'The node cannot move in that direction.',
    },
  },
} as const

export function panelText(lang: Lang) {
  return PANEL[lang]
}

export function editErrorText(lang: Lang, error: EditError): string {
  return PANEL[lang].errors[error.code](error.subject ?? '')
}
