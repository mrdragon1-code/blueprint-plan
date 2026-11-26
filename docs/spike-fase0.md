# Fase 0: esito dello spike (2026-11-25, Claude Code 2.1.330)

Mod di prova (rimossa dopo lo spike): `~/.claude/dev-mods/<sessione>/blueprint-spike/` (`hooks/register.ts` + `hooks/lib.ts`).
Fixture (rimossa): `.blueprint/spike.md`.

| Rischio | Esito | Come è stato verificato |
| --- | --- | --- |
| (a) Aggiungere il blueprint al promemoria della Plan Mode | **OK** | `on('prompt.attachment', { type: 'plan_mode' })` → `next(e)` e testo aggiunto in coda. `claude -p --permission-mode plan`: il modello riporta l'ID `SPIKE-1` e il marker. |
| (b) Leggere i file del progetto con `$.fs` | **OK** | `$.fs.read('.blueprint/spike.md')` funziona con percorso relativo, sia nell'hook sia nel comando. |
| (c) Entrare in Plan Mode da un comando | **Scartato** | Non esiste un `/plan` in `$.command.list()` e nessuna API della mod imposta la modalità. Il ripiego con `$.prompt.submit` (chiedere al modello di chiamare `EnterPlanMode`) non ha dato un risultato affidabile: in headless il prompt non parte, e in interattivo il comando ha risposto "inviato" ma il turno non è arrivato. **Decisione:** `/blueprint inject` mette il blueprint nel contesto con il campo `context` della risposta del comando e chiede all'utente di passare in Plan Mode con Shift+Tab. Il resto lo fa l'iniezione automatica. |
| (d) Import di altri file della mod | **OK** per i file relativi (`./lib`). Per i pacchetti npm, decisione: **bundle con esbuild** di core + `yaml` in un unico modulo, perché il modulo non ha Node e non risolve `node_modules`. |

## Conseguenze per le fasi successive
- L'iniezione automatica (Fase 2) usa `prompt.attachment`; non serve il ripiego con `prompt.submit`.
- `/blueprint inject`: se l'utente è già in Plan Mode, basta rigenerare il file, perché il prossimo promemoria lo rilegge. Altrimenti si usa `$.prompt.submit`, se (c) viene confermato in interattivo, oppure si dice all'utente di premere Shift+Tab.
- `$.fs` risolve i percorsi relativi dalla cartella corrente della sessione, che può cambiare: la mod costruisce sempre i percorsi partendo da `$.session.root()`.
- `$.prompt.submit` accetta solo `text`, non `context`: il blueprint va nel testo, oppure si lascia fare a `prompt.attachment`.
- Su Windows, in Git Bash, i comandi slash in `claude -p` vanno lanciati con `MSYS_NO_PATHCONV=1`, altrimenti `/x` diventa un percorso.
- Per la pubblicazione (Fase 5), `claude plugin validate` chiede README.md (almeno 40 parole), LICENSE (o `license` in `plugin.json`) e un'icona PNG quadrata.
