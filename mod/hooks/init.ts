// /blueprint init: un blueprint.yaml minimo da compilare, per chi parte da zero.
import type { Lang } from './vendor/core.js'

const TEMPLATE = {
  it: `# Blueprint del progetto: idee e requisiti in forma gerarchica, con priorità.
# Blueprint Plan lo compila in Markdown e lo dà a Claude in Plan Mode.
# Campi di un nodo: id, type (epic | feature | requirement | constraint | decision | question),
# title, priority (must | should | could | wont; se manca la eredita dal genitore),
# status (idea | agreed | done), description, acceptance, depends_on, rank, children.
version: 1

project:
  name: Il mio progetto
  vision: In una frase, che cosa deve ottenere il progetto.
  context: Per chi è, i vincoli di tempo e di squadra, cosa esiste già.
  constraints:
    - Un vincolo tecnico o di business che il progetto deve rispettare.
  non_goals:
    - Qualcosa che il progetto non farà.

nodes:
  - id: CORE
    type: epic
    title: La funzione principale
    priority: must
    children:
      - id: CORE.FIRST
        type: requirement
        title: Il primo requisito da realizzare
        acceptance:
          - Un criterio verificabile che dice quando il requisito è soddisfatto.
`,
  en: `# Project blueprint: ideas and requirements as a hierarchy, with priorities.
# Blueprint Plan compiles it to Markdown and gives it to Claude in Plan Mode.
# Node fields: id, type (epic | feature | requirement | constraint | decision | question),
# title, priority (must | should | could | wont; inherited from the parent when missing),
# status (idea | agreed | done), description, acceptance, depends_on, rank, children.
version: 1

project:
  name: My project
  vision: In one sentence, what the project must achieve.
  context: Who it is for, time and team constraints, what already exists.
  constraints:
    - A technical or business constraint the project must respect.
  non_goals:
    - Something the project will not do.

nodes:
  - id: CORE
    type: epic
    title: The main feature
    priority: must
    children:
      - id: CORE.FIRST
        type: requirement
        title: The first requirement to build
        acceptance:
          - A verifiable criterion that says when the requirement is met.
`,
} as const

export function initTemplate(lang: Lang): string {
  return TEMPLATE[lang]
}
