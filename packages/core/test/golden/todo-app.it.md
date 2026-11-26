<!-- File generato da Blueprint Plan a partire da todo-app.blueprint.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->
<!-- blueprint-source-sha256: 9d9947fb62a79a091e5ac0b9bcffbb94d4b894a9ce3739e61e15934a577a1c09 -->

# Blueprint: Todo App

> File generato da `todo-app.blueprint.yaml`: non modificarlo a mano, le modifiche vanno fatte nella sorgente.

## Visione e contesto

**Visione:** Una lista di cose da fare veloce, che funziona anche offline.

**Contesto:** Progetto personale; un solo sviluppatore, rilascio in quattro settimane.

### Vincoli

- Solo browser moderni (ultime due versioni di Chrome, Firefox, Safari).
- Nessun backend a pagamento.

### Non-obiettivi

- Collaborazione in tempo reale tra più utenti.
- App native per iOS e Android.

## Requisiti

### [TASKS] Gestione delle attività

**Tipo:** epic · **Priorità:** Must · **Stato:** idea

#### [TASKS.CREATE] Creare un'attività

**Tipo:** requisito · **Priorità:** Must (rank 1) · **Stato:** idea

**Criteri di accettazione:**

- [ ] Premendo Invio nel campo di testo l'attività compare in cima alla lista.
- [ ] Un titolo vuoto non crea nessuna attività.

#### [TASKS.COMPLETE] Segnare un'attività come fatta

**Tipo:** requisito · **Priorità:** Must (rank 2) · **Stato:** idea

**Criteri di accettazione:**

- [ ] Un clic sulla casella barra il titolo e sposta l'attività in fondo.

**Dipende da:** `TASKS.CREATE`

#### [TASKS.DELETE] Eliminare un'attività

**Tipo:** requisito · **Priorità:** Should · **Stato:** idea

**Criteri di accettazione:**

- [ ] L'eliminazione si può annullare per 5 secondi.

**Dipende da:** `TASKS.CREATE`

### [STORAGE] Salvataggio locale

**Tipo:** funzionalità · **Priorità:** Must · **Stato:** idea

> Le attività restano nel browser e sopravvivono alla chiusura della scheda.
> Niente sincronizzazione tra dispositivi nella prima versione.

**Criteri di accettazione:**

- [ ] Dopo un ricaricamento della pagina la lista è identica.
- [ ] Funziona senza connessione di rete.

#### [STORAGE.ENGINE] IndexedDB invece di localStorage

**Tipo:** decisione · **Priorità:** Must · **Stato:** concordato

> localStorage è sincrono e limitato a circa 5 MB.

### [FILTERS] Filtri per stato

**Tipo:** funzionalità · **Priorità:** Could · **Stato:** idea

**Criteri di accettazione:**

- [ ] Si può mostrare solo Tutte, Da fare o Fatte.

**Dipende da:** `STORAGE`

#### [FILTERS.URL] Il filtro attivo va salvato nell'URL?

**Tipo:** domanda · **Priorità:** Could · **Stato:** idea

### [THEMES] Temi personalizzati

**Tipo:** funzionalità · **Priorità:** Won't · **Stato:** idea

> Rimandato a dopo il primo rilascio.

### [A11Y] Accessibilità WCAG 2.2 AA

**Tipo:** vincolo · **Priorità:** Must · **Stato:** idea

## Matrice delle priorità

### Must (5)

- `TASKS.CREATE` — Creare un'attività
- `TASKS.COMPLETE` — Segnare un'attività come fatta
- `TASKS` — Gestione delle attività
- `STORAGE` — Salvataggio locale
- `A11Y` — Accessibilità WCAG 2.2 AA

### Should (1)

- `TASKS.DELETE` — Eliminare un'attività

### Could (1)

- `FILTERS` — Filtri per stato

### Won't (1)

- `THEMES` — Temi personalizzati

## Dipendenze

- `TASKS.COMPLETE` dipende da `TASKS.CREATE`
- `TASKS.DELETE` dipende da `TASKS.CREATE`
- `FILTERS` dipende da `STORAGE`

Ordine suggerito (prima le dipendenze):

1. `TASKS.CREATE` — Creare un'attività
2. `TASKS.COMPLETE` — Segnare un'attività come fatta
3. `TASKS.DELETE` — Eliminare un'attività
4. `STORAGE` — Salvataggio locale
5. `FILTERS` — Filtri per stato

## Domande aperte e decisioni

### Domande aperte

- `FILTERS.URL` — Il filtro attivo va salvato nell'URL? (Could, sotto `FILTERS`)

### Decisioni

- `STORAGE.ENGINE` — IndexedDB invece di localStorage (concordato, sotto `STORAGE`)
  > localStorage è sincrono e limitato a circa 5 MB.

## Direttive di pianificazione

Quando pianifichi a partire da questo blueprint:

1. Definisci prima l'architettura e i confini dei moduli, poi i passi di implementazione.
2. Scrivi un ADR breve (contesto, decisione, conseguenze) per ogni scelta non ovvia.
3. Copri tutti i requisiti Must: `TASKS`, `TASKS.CREATE`, `TASKS.COMPLETE`, `STORAGE`, `A11Y`.
4. Cita gli ID dei requisiti (per esempio `[AUTH]`) nei passi del piano a cui si riferiscono.
5. Prima di decidere, chiarisci con l'utente le domande aperte: `FILTERS.URL`.
6. Non scrivere codice prima che il piano sia stato approvato.
