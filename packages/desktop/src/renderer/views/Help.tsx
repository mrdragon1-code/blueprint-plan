import { SHORTCUTS } from '../shortcuts'
import { Modal } from './Dialogs'

interface HelpProps {
  onClose(): void
}

/** Come si usa l'app: i passi, cosa vogliono dire colori e segni, tutte le scorciatoie. */
export function Help({ onClose }: HelpProps) {
  return (
    <Modal
      title="Come si usa Blueprint Plan"
      wide
      // In cima: prende il focus all'apertura, così l'aiuto si apre dall'inizio e non dal fondo.
      headerAction={
        <button type="button" className="button" title="Chiudi l'aiuto (Esc)" onClick={onClose}>
          Chiudi l'aiuto
        </button>
      }
      onClose={onClose}
    >
      <div className="help">
        <section>
          <h3>In breve</h3>
          <ol>
            <li>Apri il blueprint.yaml del progetto: l'app lo riapre da sola al prossimo avvio.</li>
            <li>Seleziona un nodo nell'albero e modificalo nel form; aggiungi, sposta ed elimina dalla barra sopra l'albero.</li>
            <li>Controlla i problemi in basso e la scheda Assistente, che propone come correggere priorità e struttura; l'anteprima mostra il Markdown che riceverà la Plan Mode.</li>
            <li>
              Per ciò che le regole non sanno scrivere (criteri di accettazione, epic da scomporre) chiedi a Claude dalla scheda
              Assistente; per migliorare un piano, dalla scheda Copertura. Le sue proposte si applicano solo con un clic.
            </li>
            <li>Salva con Ctrl+S. Se il file cambia su disco (un editor, Claude Code), l'app te lo dice prima di sovrascrivere.</li>
          </ol>
        </section>

        <section>
          <h3>Legenda</h3>
          <dl className="legend">
            <dt>
              <span className="priority p-must">Must</span>
            </dt>
            <dd>Priorità scritta nel nodo.</dd>
            <dt>
              <span className="priority p-must inherited">Must</span>
            </dt>
            <dd>Priorità ereditata dal genitore.</dd>
            <dt>
              <span className="count error">1</span> <span className="count warning">2</span>
            </dt>
            <dd>Errori e avvisi del nodo: i dettagli sono in cima al form e nell'elenco dei problemi.</dd>
            <dt>
              <span className="done-sample">Titolo</span>
            </dt>
            <dd>Nodo con stato «Fatto».</dd>
          </dl>
        </section>

        {SHORTCUTS.map(group => (
          <section key={group.title}>
            <h3>{group.title}</h3>
            {group.when !== undefined && <p className="muted small">{group.when}</p>}
            <table className="shortcuts">
              <tbody>
                {group.items.map(item => (
                  <tr key={item.action}>
                    <td className="keys">
                      {item.keys.map((key, i) => (
                        <span key={key}>
                          {i > 0 && <span className="muted">{item.sequence ? ' poi ' : ' o '}</span>}
                          <kbd>{key}</kbd>
                        </span>
                      ))}
                    </td>
                    <td>{item.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </Modal>
  )
}
