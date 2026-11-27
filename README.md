# Blueprint Plan

Una mod di [Claude Code](https://claude.com/claude-code) per pianificare prima di scrivere codice. Scrivi idee e requisiti in un file `blueprint.yaml` gerarchico, con priorità MoSCoW. La mod lo compila in un documento Markdown e lo dà a Claude ogni volta che entri in Plan Mode. Quando Claude presenta il piano, la mod controlla che citi tutti i requisiti Must.

Accanto alla mod c'è un'[app desktop](#app-desktop) per modificare il blueprint in modo visuale. Ha un albero dei nodi, una mappa, la copertura del piano e un assistente che corregge priorità e struttura. Quello che le regole non sanno fare lo chiede a Claude.

> *English summary:* a Claude Code mod that turns a hierarchical, prioritized `blueprint.yaml` into a requirements document, injects it into Plan Mode, and checks that the plan covers every Must requirement before you approve it. The UI and generated documents are available in Italian and English (`lang` option). A desktop app (Electron, Italian UI) edits the blueprint visually: tree and form, Markdown preview, dependency map, plan coverage, and an assistant that fixes priorities and structure with local rules and asks Claude Code (`claude -p`, your own login) for what the rules cannot write.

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

## App desktop

Un editor visuale di `blueprint.yaml`, da usare insieme alla mod o da solo. Modifica lo stesso file: le modifiche salvate arrivano alla mod entro 2 secondi. L'app non scrive `requirements.md`, che resta compito della mod.

**Installarla su Windows.** Scarica `Blueprint-Plan-Setup-<versione>.exe` dalla pagina Releases del repository e avvialo.
- L'installazione è per il tuo utente e non chiede i permessi di amministratore. Puoi scegliere la cartella; l'app compare nel menu Start e sul desktop.
- L'installer non è firmato. Windows SmartScreen mostra «Windows ha protetto il PC»: scegli «Ulteriori informazioni», poi «Esegui comunque».
- Si disinstalla da Impostazioni › App. Le impostazioni dell'app restano in `%APPDATA%\Blueprint Plan`.
- Non c'è l'aggiornamento automatico: per una versione nuova, scarica e installa il nuovo installer.

**Dal codice.**

```
npm install
npm run desktop        compila e avvia l'app
npm run dev:desktop    avvio per lo sviluppo, con ricarica automatica
npm run dist:desktop   crea l'installer in packages/desktop/dist/
```

Al primo avvio Electron scarica il suo eseguibile. Poi l'app riapre da sola l'ultimo blueprint. Puoi anche passarle un file: `npx electron packages/desktop percorso/blueprint.yaml`, dopo `npm run build -w @blueprint-plan/desktop`.

**Cosa trovi.**
- **Albero e form.** Selezioni un nodo, lo modifichi nel form, aggiungi, sposti ed elimini dalla barra sopra l'albero. Le modifiche passano dal core, come quelle del pannello della mod:
  - commenti e formattazione restano;
  - gli ID nuovi hanno il prefisso del genitore;
  - una rinomina aggiorna le dipendenze che citano il nodo.
- **Problemi.** Errori e avvisi del validatore. Un clic porta al nodo o alla riga dello YAML.
- **Anteprima.** Il Markdown che riceverà la Plan Mode, calcolato mentre scrivi.
- **Assistente.** Regole locali trovano le incoerenze e propongono correzioni:
  - cicli di dipendenze;
  - un figlio più importante del genitore;
  - una dipendenza meno importante del nodo che dipende da lei;
  - un nodo fatto che dipende da nodi non fatti;
  - fratelli fuori ordine;
  - rank ripetuti.

  Ogni correzione è provata prima di mostrartela. Vedi le righe che cambiano e il numero di errori e avvisi dopo la correzione. Si applica con un clic e Ctrl+Z la annulla.
- **Claude.** Per ciò che le regole non sanno scrivere (criteri di accettazione, epic da scomporre, requisiti ambigui) c'è «Chiedi a Claude». Le proposte di Claude passano dagli stessi controlli dell'assistente e non si applicano mai da sole.
- **Mappa.** La gerarchia da sinistra a destra e le dipendenze tratteggiate, con un colore per priorità. Un clic seleziona il nodo anche nell'albero.
- **Copertura.** Scegli un piano recente della Plan Mode (`~/.claude/plans`), un altro file o un testo incollato. Vedi quali Must cita, con la stessa regola del controllo della mod. Da qui puoi chiedere a Claude come migliorare il piano: i suggerimenti si copiano con un clic.
- **YAML.** L'editor del file, per ciò che l'albero non mostra o per correggere un errore di sintassi.

F1 apre l'aiuto, con la legenda e tutte le scorciatoie. Le principali:

| Tasto | Azione |
| --- | --- |
| Ctrl+O / Ctrl+S | Apri / salva |
| Ctrl+Z / Ctrl+Y | Annulla / ripeti, fuori dai campi del form |
| ↑ ↓ ← → | Muoversi nell'albero, aprire e chiudere i figli |
| Alt+frecce | Spostare il nodo su, giù, dentro, fuori |
| Invio / Canc | Modificare il titolo / eliminare il nodo, con conferma |

**Il file su disco.**
- Salvare scrive in un file temporaneo e poi lo rinomina, così chi legge non vede mai un file scritto a metà.
- Se il file è cambiato su disco nel frattempo (un editor, Claude Code), l'app non lo sovrascrive. Te lo dice e ti fa scegliere quale versione tenere.
- Senza modifiche in corso, la versione nuova si carica da sola.

**Claude.**
- Serve [Claude Code](https://claude.com/claude-code) installato e con l'accesso fatto: l'app usa `claude -p` con il tuo login, senza chiavi API da configurare.
- Prima di mandare il blueprint o un piano, l'app chiede il consenso, una volta per tipo.
- Claude riceve solo quel testo e risponde con proposte in JSON. Non ha strumenti (`--tools ""`), gira in `--safe-mode` da una cartella temporanea e non legge `CLAUDE.md`, plugin, hook o server MCP.
- Le richieste contano nei limiti del tuo account. Puoi annullarle, e dopo 3 minuti si interrompono da sole.

**Sicurezza.** La finestra gira in sandbox, con `contextIsolation` attivo e una politica di sicurezza dei contenuti (CSP). Il renderer non tocca il disco: il processo principale scrive solo nel blueprint aperto e legge solo i piani elencati o scelti da te.

## Sviluppo

```
npm install
npm run check
```

`npm run check` esegue nell'ordine:
- `build`: impacchetta il core con esbuild in `mod/hooks/vendor/`;
- i controlli dei tipi del core e dell'app desktop;
- i test del core e dell'app desktop con vitest, e quelli della mod con `claude plugin test`;
- `claude plugin validate`, che controlla anche i tipi della mod.

Dopo ogni modifica a `packages/core` va rilanciato `npm run build`, perché la mod gira senza Node e senza `node_modules` e usa solo il core impacchettato. La CI su GitHub ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) esegue gli stessi controlli e la build dell'app desktop, su Node 22 e 24. Fallisce se `mod/hooks/vendor/` non è aggiornato rispetto al core. Un secondo job costruisce l'installer su Windows, senza pubblicarlo.

Per pubblicare una versione:
1. aggiorna `version` in `packages/desktop/package.json`;
2. crea un tag uguale, per esempio `v0.2.0`, e fai il push del tag.

Il tag deve stare su un commit del ramo principale. Il workflow [`release.yml`](.github/workflows/release.yml) esegue i test, costruisce l'installer e lo allega alla release insieme alla sua impronta SHA-256.

```
packages/core/     core puro: parse, validazione, render, modifiche, copertura, assistente (TypeScript, vitest)
packages/desktop/  app desktop: Electron, React, mappa con React Flow, chiamate a Claude Code
mod/               la mod: hook, comandi, pannello, test (claude plugin test)
schema/            JSON Schema di blueprint.yaml
examples/          due blueprint di esempio
scripts/           build del core dentro la mod
docs/              note di progetto
```

Il formato è versionato (`version: 1`). Una versione futura del formato avrà un numero nuovo. La mod rifiuta con un messaggio chiaro le versioni che non conosce, invece di interpretarle male.

## Licenza

[MIT](LICENSE)
