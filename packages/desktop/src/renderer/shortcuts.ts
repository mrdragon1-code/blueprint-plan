// Tutte le scorciatoie dell'app, per la finestra di aiuto. Chi aggiunge un tasto lo aggiunge anche qui.

export interface Shortcut {
  /** Ogni voce è un tasto o una combinazione; più voci sono alternative, o una sequenza con `sequence`. */
  keys: string[]
  sequence?: boolean
  action: string
}

export interface ShortcutGroup {
  title: string
  /** Quando valgono, se non sempre. */
  when?: string
  items: Shortcut[]
}

export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: 'Generali',
    when: 'Ctrl+Z e Ctrl+Y fuori dai campi del form; dentro un campo annullano la digitazione',
    items: [
      { keys: ['Ctrl+O'], action: 'Apri un blueprint' },
      { keys: ['Ctrl+S'], action: 'Salva' },
      { keys: ['Ctrl+Z'], action: 'Annulla l’ultima modifica' },
      { keys: ['Ctrl+Y', 'Ctrl+Shift+Z'], action: 'Ripeti' },
      { keys: ['F1'], action: 'Apri questo aiuto' },
    ],
  },
  {
    title: 'Albero dei nodi',
    when: 'con il focus sull’albero (clic su un nodo)',
    items: [
      { keys: ['↑', '↓'], action: 'Nodo precedente / successivo' },
      { keys: ['Home', 'Fine'], action: 'Primo / ultimo nodo' },
      { keys: ['→'], action: 'Apre i figli, poi scende al primo figlio' },
      { keys: ['←'], action: 'Chiude i figli, poi sale al genitore' },
      { keys: ['Invio'], action: 'Modifica il titolo nel form' },
      { keys: ['Alt+↑', 'Alt+↓'], action: 'Sposta il nodo su / giù' },
      { keys: ['Alt+→'], action: 'Sposta il nodo dentro quello precedente' },
      { keys: ['Alt+←'], action: 'Sposta il nodo fuori dal genitore' },
      { keys: ['Canc'], action: 'Elimina il nodo, con conferma' },
    ],
  },
  {
    title: 'Form del nodo',
    when: 'una modifica si applica anche uscendo dal campo',
    items: [
      { keys: ['Invio'], action: 'Applica il campo (campi su una riga)' },
      { keys: ['Ctrl+Invio'], action: 'Applica il campo (descrizione, criteri)' },
      { keys: ['Esc'], action: 'Annulla la modifica del campo' },
      { keys: ['Tab', 'Shift+Tab'], action: 'Campo successivo / precedente' },
    ],
  },
  {
    title: 'Mappa',
    items: [
      { keys: ['Clic'], action: 'Seleziona il nodo, anche nell’albero e nel form' },
      { keys: ['Tab', 'Invio'], sequence: true, action: 'Porta il focus su un nodo e lo seleziona' },
      { keys: ['Rotella'], action: 'Ingrandisce / riduce' },
      { keys: ['Trascina'], action: 'Sposta la vista (anche nella minimappa)' },
    ],
  },
  {
    title: 'Editor YAML',
    items: [
      { keys: ['Ctrl+Z', 'Ctrl+Y'], action: 'Annulla / ripeti, con la stessa cronologia dei pulsanti' },
      { keys: ['Ctrl+F'], action: 'Cerca e sostituisci' },
      { keys: ['Tab', 'Shift+Tab'], action: 'Aumenta / riduce il rientro' },
      { keys: ['Esc', 'Tab'], sequence: true, action: 'Esce dall’editor' },
    ],
  },
  {
    title: 'Finestre',
    items: [
      { keys: ['Invio'], action: 'Conferma l’aggiunta di un nodo' },
      { keys: ['Esc'], action: 'Chiude senza fare nulla' },
    ],
  },
]
