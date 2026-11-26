<!-- File generato da Blueprint Plan a partire da examples/todo-app.blueprint.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->

# Architettura: Todo App

> Scheletro da completare nel piano: responsabilità, interfacce e dati di ogni componente, e un ADR per ogni scelta. I requisiti completi sono in `.blueprint/requirements.md`.

## Vincoli

- Solo browser moderni (ultime due versioni di Chrome, Firefox, Safari).
- Nessun backend a pagamento.
- `A11Y` — Accessibilità WCAG 2.2 AA

## Fuori ambito

- Collaborazione in tempo reale tra più utenti.
- App native per iOS e Android.

## Componenti candidati

Uno per ogni nodo di primo livello del blueprint: è un punto di partenza, il piano può unirli o dividerli.

### Gestione delle attività (`TASKS`)

_Da definire: responsabilità, interfacce, dati._

**Requisiti:** `TASKS.CREATE`, `TASKS.COMPLETE`, `TASKS.DELETE`

### Salvataggio locale (`STORAGE`)

_Da definire: responsabilità, interfacce, dati._

### Filtri per stato (`FILTERS`)

_Da definire: responsabilità, interfacce, dati._

### Temi personalizzati (`THEMES`)

_Da definire: responsabilità, interfacce, dati._

### Accessibilità WCAG 2.2 AA (`A11Y`)

_Da definire: responsabilità, interfacce, dati._

## Ordine di costruzione

Dalle dipendenze dichiarate: ogni voce viene dopo quelle da cui dipende.

1. `TASKS` — Gestione delle attività
2. `TASKS.CREATE` — Creare un'attività
3. `TASKS.COMPLETE` — Segnare un'attività come fatta
4. `TASKS.DELETE` — Eliminare un'attività
5. `STORAGE` — Salvataggio locale
6. `FILTERS` — Filtri per stato
7. `THEMES` — Temi personalizzati
8. `A11Y` — Accessibilità WCAG 2.2 AA

## Decisioni (ADR)

Per ogni decisione: contesto, opzioni considerate, decisione, conseguenze.

### ADR `STORAGE.ENGINE` — IndexedDB invece di localStorage

> localStorage è sincrono e limitato a circa 5 MB.

## Domande aperte che possono cambiare l'architettura

- `FILTERS.URL` — Il filtro attivo va salvato nell'URL?
