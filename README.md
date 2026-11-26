# Blueprint Plan

Una mod di [Claude Code](https://claude.com/claude-code) per pianificare prima di scrivere codice. Scrivi idee e requisiti in un file `blueprint.yaml` gerarchico, con priorità MoSCoW. La mod lo compila in un documento Markdown e lo dà a Claude ogni volta che entri in Plan Mode. Quando Claude presenta il piano, la mod controlla che citi tutti i requisiti Must.

> *English summary:* a Claude Code mod that turns a hierarchical, prioritized `blueprint.yaml` into a requirements document, injects it into Plan Mode, and checks that the plan covers every Must requirement before you approve it. The UI and generated documents are available in Italian and English (`lang` option).

![Icona](mod/.claude-plugin/icon.png)

## Come funziona

1. **Scrivi il blueprint.** Progetto (visione, contesto, vincoli, cosa resta fuori) e un albero di nodi con ID, tipo, priorità, criteri di accettazione e dipendenze. Puoi modificarlo nell'editor o dal pannello `/blueprint open`.
2. **La mod lo compila** in `.blueprint/requirements.md`: requisiti per gerarchia, matrice delle priorità, ordine suggerito dalle dipendenze, domande aperte, decisioni e direttive di pianificazione. Il file si aggiorna da solo, entro 2 secondi da ogni modifica, e una riga di stato riassume Must, errori e avvisi.
3. **In Plan Mode Claude lo riceve** in coda al promemoria della Plan Mode, con le istruzioni di definire prima l'architettura, scrivere un ADR per ogni scelta non ovvia, coprire tutti i Must e citarne gli ID nei passi.
4. **Quando Claude presenta il piano** (ExitPlanMode), la mod verifica che citi tutti i Must ancora da fare. Con l'opzione predefinita, un piano incompleto torna a Claude con la lista dei Must mancanti prima che tu lo veda.

## Installazione

Dal repository GitHub che contiene questo progetto, al prompt di Claude Code (sostituisci `<owner>/<repo>` con il nome del repository):

```
/plugin install blueprint-plan --marketplace <owner>/<repo>
```

Claude Code chiede di aggiungere il marketplace (rispondi `y`) e in quale ambito installare la mod.

Per provarla da una copia locale, senza installarla:

```
claude --plugin-dir ./mod
```

## Primi passi

```
/blueprint init      crea blueprint.yaml da compilare
/blueprint open      apre il pannello per modificarlo
/blueprint           compila e mostra errori e avvisi
```

Poi entra in Plan Mode (Shift+Tab) e chiedi a Claude di pianificare. Trovi due esempi completi in [`examples/`](examples/).

## Il formato

```yaml
# yaml-language-server: $schema=./schema/blueprint.schema.json
version: 1
project:
  name: Todo App
  vision: Una lista di cose da fare veloce, che funziona anche offline.
  constraints: [Solo browser moderni.]
  non_goals: [App native.]
nodes:
  - id: TASKS
    type: epic
    title: Gestione delle attività
    priority: must
    children:
      - id: TASKS.CREATE
        type: requirement
        title: Creare un'attività
        acceptance:
          - Premendo Invio l'attività compare in cima alla lista.
      - id: TASKS.DELETE
        type: requirement
        title: Eliminare un'attività
        priority: should
        depends_on: [TASKS.CREATE]
```

| Campo | Valori | Note |
| --- | --- | --- |
| `id` | lettera iniziale, poi lettere, cifre, `_`, `-`, `.` | Univoco. È il riferimento usato nel piano. |
| `type` | `epic`, `feature`, `requirement`, `constraint`, `decision`, `question` | |
| `title` | testo | Obbligatorio. |
| `priority` | `must`, `should`, `could`, `wont` | Se manca, la eredita dal genitore (alla radice: `should`). |
| `status` | `idea`, `agreed`, `done` | Predefinito `idea`. |
| `description`, `acceptance`, `depends_on`, `rank`, `children` | | `acceptance` è una lista di criteri verificabili, `depends_on` una lista di ID. |

Il validatore segnala errori (ID duplicati, dipendenze verso nodi che non esistono, cicli) e avvisi: un figlio con priorità più alta del genitore, un Must senza criteri di accettazione, una domanda aperta sotto un Must. Con gli errori il Markdown non viene scritto, e in Plan Mode Claude ti chiede di correggerli. Per l'autocompletamento in VS Code c'è lo schema in [`schema/blueprint.schema.json`](schema/blueprint.schema.json).

## Comandi

| Comando | Cosa fa |
| --- | --- |
| `/blueprint` o `/blueprint build` | Compila il blueprint e aggiorna il Markdown. |
| `/blueprint check` | Controlla il blueprint senza scrivere file. |
| `/blueprint inject` | Aggiunge il blueprint al contesto della conversazione, anche fuori dalla Plan Mode. |
| `/blueprint open` | Apre il pannello: albero dei nodi con priorità, errori e avvisi, e modifica dei nodi. |
| `/blueprint coverage [piano]` | Mostra quali Must cita un piano. Senza percorso usa l'ultimo piano della Plan Mode. |
| `/blueprint init` | Crea un `blueprint.yaml` minimo da compilare, se non esiste. |

**Il pannello.** Premere un nodo lo seleziona, ripremerlo apre o chiude i figli. Sotto l'albero cambi priorità, tipo e stato dai menu. I tasti rapidi:

| Tasto | Azione |
| --- | --- |
| `e` | Modifica (titolo, ID, descrizione, criteri, dipendenze) |
| `a` | Aggiunge un fratello |
| `c` | Aggiunge un figlio |
| `n` | Aggiunge un nodo radice |
| `u` / `j` | Sposta su / giù |
| `i` / `o` | Sposta dentro (sotto il fratello precedente) / fuori |
| `x` | Elimina, con conferma |

Le modifiche dal pannello:
- conservano commenti e formattazione dello YAML;
- danno ai nodi nuovi un ID con il prefisso del genitore (`CORE.LOGIN`);
- con la rinomina aggiornano i `depends_on` che citano il nodo, con l'eliminazione li ripuliscono;
- non scrivono nulla se il file è cambiato su disco nel frattempo.

## Opzioni

Si cambiano dal menu di configurazione di Claude Code, oppure in `pluginConfigs` nelle impostazioni.

| Opzione | Predefinito | Cosa fa |
| --- | --- | --- |
| `source` | `blueprint.yaml` | Il blueprint, relativo alla radice del progetto. |
| `output` | `.blueprint/requirements.md` | Il Markdown generato. Deve stare dentro il progetto ed essere diverso dal sorgente. |
| `lang` | `it` | Lingua dei documenti e dei messaggi: `it` o `en`. |
| `autoInject` | `true` | Aggiunge il blueprint al promemoria della Plan Mode. |
| `maxChars` | `40000` | Oltre questa lunghezza si inietta l'inizio del documento e il percorso del file completo (minimo 1000). |
| `planCheck` | `block` | `block`: un piano che non cita tutti i Must torna a Claude (al massimo 2 volte, poi passa con un avviso). `warn`: avvisa soltanto. `off`: nessun controllo. |
| `architecture` | `false` | Scrive anche `architecture.md` accanto ai requisiti: vincoli, componenti candidati, ordine di costruzione e ADR da completare nel piano. Non sovrascrive mai un file omonimo scritto a mano. |

**Quali Must contano per la copertura.** Contano i Must ancora da fare, esclusi domande, decisioni e nodi `done`. Un epic con figli Must conta attraverso i suoi figli: citare solo l'epic non basta. Un Must senza figli Must è coperto se il piano cita lui o uno dei suoi discendenti. Gli ID valgono come token interi: `CORE` non copre `CORE.LOGIN`, e un ID dentro un percorso o un URL non conta.

## Sviluppo

```
npm install
npm run check
```

`npm run check` esegue nell'ordine:
- `build`: impacchetta il core con esbuild in `mod/hooks/vendor/`;
- i controlli dei tipi del core;
- i test del core con vitest e quelli della mod con `claude plugin test`;
- `claude plugin validate`, che controlla anche i tipi della mod.

Dopo ogni modifica a `packages/core` va rilanciato `npm run build`, perché la mod gira senza Node e senza `node_modules` e usa solo il core impacchettato. La CI su GitHub ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) esegue gli stessi controlli e fallisce se `mod/hooks/vendor/` non è aggiornato rispetto al core.

```
packages/core/   core puro: parse, validazione, render, modifiche, copertura (TypeScript, vitest)
mod/             la mod: hook, comandi, pannello, test (claude plugin test)
schema/          JSON Schema di blueprint.yaml
examples/        due blueprint di esempio
scripts/         build del core dentro la mod
docs/            note di progetto
```

Il formato è versionato (`version: 1`). Una versione futura del formato avrà un numero nuovo. La mod rifiuta con un messaggio chiaro le versioni che non conosce, invece di interpretarle male.

## Licenza

[MIT](LICENSE)
