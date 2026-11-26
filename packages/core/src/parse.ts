// Da testo YAML a modello normalizzato. Controlla solo la struttura:
// le regole sul contenuto (ID duplicati, dipendenze, cicli) stanno in validate.ts.

import { isNode, LineCounter, parseDocument } from 'yaml';
import {
  DEFAULT_PRIORITY,
  DEFAULT_STATUS,
  formatPath,
  ID_PATTERN,
  NODE_TYPES,
  PRIORITIES,
  SCHEMA_VERSION,
  STATUSES,
  type Blueprint,
  type BlueprintNode,
  type Diagnostic,
  type DiagnosticCode,
  type Path,
  type Priority,
  type Project,
} from './schema.ts';

export interface SourcePosition {
  line: number;
  column: number;
}

export interface ParseResult {
  /** Assente se ci sono errori di struttura. */
  blueprint?: Blueprint;
  diagnostics: Diagnostic[];
  /** Posizione nel sorgente del percorso dato, o del suo antenato più vicino che esiste. */
  locate: (path: Path) => SourcePosition | undefined;
}

const ROOT_KEYS = ['version', 'project', 'nodes'];
const PROJECT_KEYS = ['name', 'vision', 'context', 'constraints', 'non_goals'];
const NODE_KEYS = ['id', 'type', 'title', 'priority', 'rank', 'description', 'acceptance', 'depends_on', 'status', 'children'];

type Plain = Record<string, unknown>;

function invalidIdMessage(value: unknown): string {
  return `ID ${JSON.stringify(value)} non valido: deve iniziare con una lettera e contenere solo lettere, cifre, "_", "-" o ".".`;
}

function isPlainObject(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parse(source: string): ParseResult {
  const lineCounter = new LineCounter();
  const doc = parseDocument(source, { lineCounter, prettyErrors: false });
  const diagnostics: Diagnostic[] = [];

  const locate = (path: Path): SourcePosition | undefined => {
    for (let len = path.length; len >= 0; len--) {
      const node = len === 0 ? doc.contents : doc.getIn(path.slice(0, len), true);
      if (isNode(node) && node.range) {
        const pos = lineCounter.linePos(node.range[0]);
        return { line: pos.line, column: pos.col };
      }
    }
    return undefined;
  };

  const report = (code: DiagnosticCode, message: string, path: Path, severity: Diagnostic['severity'] = 'error'): void => {
    const diagnostic: Diagnostic = { severity, code, message, path };
    const pos = locate(path);
    if (pos) {
      diagnostic.line = pos.line;
      diagnostic.column = pos.column;
    }
    diagnostics.push(diagnostic);
  };

  for (const err of doc.errors) {
    const pos = lineCounter.linePos(err.pos[0]);
    diagnostics.push({
      severity: 'error',
      code: 'yaml-syntax',
      message: `YAML non valido: ${err.message.split('\n')[0]}`,
      path: [],
      line: pos.line,
      column: pos.col,
    });
  }
  if (diagnostics.length > 0) return { diagnostics, locate };

  let root: unknown;
  try {
    root = doc.toJS();
  } catch (err) {
    report('yaml-syntax', `YAML non valido: ${err instanceof Error ? err.message : String(err)}`, []);
    return { diagnostics, locate };
  }
  if (!isPlainObject(root)) {
    report('invalid-structure', 'Il file deve contenere una mappa con le chiavi version, project e nodes.', []);
    return { diagnostics, locate };
  }

  const checkKeys = (obj: Plain, allowed: string[], path: Path): void => {
    for (const key of Object.keys(obj)) {
      if (!allowed.includes(key)) {
        report('unknown-key', `Chiave sconosciuta "${key}" in ${formatPath(path) || 'radice'}: viene ignorata.`, [...path, key], 'warning');
      }
    }
  };

  const optionalString = (obj: Plain, key: string, path: Path): string | undefined => {
    const value = obj[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string') {
      report('invalid-value', `${formatPath([...path, key])} deve essere un testo.`, [...path, key]);
      return undefined;
    }
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  };

  /** Campo obbligatorio su una riga sola (titoli, nome del progetto): gli a capo diventano spazi. */
  const requiredLine = (obj: Plain, key: string, path: Path): string | undefined => {
    if (obj[key] === undefined || obj[key] === null) {
      report('missing-field', `Manca il campo obbligatorio ${formatPath([...path, key])}.`, path);
      return undefined;
    }
    const value = optionalString(obj, key, path);
    if (value === undefined && typeof obj[key] === 'string') {
      report('invalid-value', `${formatPath([...path, key])} non può essere vuoto.`, [...path, key]);
    }
    return value?.replace(/\s+/g, ' ');
  };

  const stringList = (obj: Plain, key: string, path: Path): string[] => {
    const value = obj[key];
    if (value === undefined || value === null) return [];
    const at = [...path, key];
    if (!Array.isArray(value)) {
      report('invalid-value', `${formatPath(at)} deve essere una lista di testi.`, at);
      return [];
    }
    const out: string[] = [];
    value.forEach((item, i) => {
      if (typeof item === 'string' && item.trim() !== '') out.push(item.trim());
      else report('invalid-value', `${formatPath([...at, i])} deve essere un testo non vuoto.`, [...at, i]);
    });
    return out;
  };

  const idList = (obj: Plain, key: string, path: Path): string[] => {
    const value = obj[key];
    if (value === undefined || value === null) return [];
    const at = [...path, key];
    if (!Array.isArray(value)) {
      report('invalid-value', `${formatPath(at)} deve essere una lista di ID.`, at);
      return [];
    }
    const out: string[] = [];
    value.forEach((item, i) => {
      if (typeof item === 'string' && ID_PATTERN.test(item)) out.push(item);
      else report('invalid-id', `${formatPath([...at, i])}: ${invalidIdMessage(item)}`, [...at, i]);
    });
    return out;
  };

  const oneOf = <T extends string>(obj: Plain, key: string, allowed: readonly T[], path: Path): T | undefined => {
    const value = obj[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) return value as T;
    report('invalid-value', `${formatPath([...path, key])} deve essere uno tra: ${allowed.join(', ')}.`, [...path, key]);
    return undefined;
  };

  checkKeys(root, ROOT_KEYS, []);

  if (root.version === undefined) {
    report('missing-field', `Manca il campo obbligatorio version (usa version: ${SCHEMA_VERSION}).`, []);
  } else if (root.version !== SCHEMA_VERSION) {
    report('unsupported-version', `Versione ${JSON.stringify(root.version)} non supportata: questa versione legge solo version: ${SCHEMA_VERSION} (un numero).`, ['version']);
  }

  let project: Project | undefined;
  if (!isPlainObject(root.project)) {
    report(root.project === undefined ? 'missing-field' : 'invalid-structure', 'project deve essere una mappa con almeno name.', ['project']);
  } else {
    const p = root.project;
    const path: Path = ['project'];
    checkKeys(p, PROJECT_KEYS, path);
    const name = requiredLine(p, 'name', path);
    const vision = optionalString(p, 'vision', path);
    const context = optionalString(p, 'context', path);
    project = {
      name: name ?? '',
      constraints: stringList(p, 'constraints', path),
      non_goals: stringList(p, 'non_goals', path),
    };
    if (vision !== undefined) project.vision = vision;
    if (context !== undefined) project.context = context;
  }

  const parseNode = (raw: unknown, path: Path, parentPriority: Priority | undefined): BlueprintNode | undefined => {
    if (!isPlainObject(raw)) {
      report('invalid-structure', `${formatPath(path)} deve essere una mappa con almeno id, type e title.`, path);
      return undefined;
    }
    checkKeys(raw, NODE_KEYS, path);

    let id: string | undefined;
    if (raw.id === undefined || raw.id === null) {
      report('missing-field', `Manca il campo obbligatorio ${formatPath([...path, 'id'])}.`, path);
    } else if (typeof raw.id !== 'string' || !ID_PATTERN.test(raw.id)) {
      report('invalid-id', invalidIdMessage(raw.id), [...path, 'id']);
    } else {
      id = raw.id;
    }

    if (raw.type === undefined || raw.type === null) {
      report('missing-field', `Manca il campo obbligatorio ${formatPath([...path, 'type'])}.`, path);
    }
    const type = oneOf(raw, 'type', NODE_TYPES, path);
    const title = requiredLine(raw, 'title', path);
    const declared = oneOf(raw, 'priority', PRIORITIES, path);
    const status = oneOf(raw, 'status', STATUSES, path) ?? DEFAULT_STATUS;
    const description = optionalString(raw, 'description', path);
    const acceptance = stringList(raw, 'acceptance', path);
    const dependsOn = idList(raw, 'depends_on', path);

    let rank: number | undefined;
    if (raw.rank !== undefined && raw.rank !== null) {
      if (typeof raw.rank === 'number' && Number.isInteger(raw.rank) && raw.rank >= 1) rank = raw.rank;
      else report('invalid-value', `${formatPath([...path, 'rank'])} deve essere un intero maggiore o uguale a 1.`, [...path, 'rank']);
    }

    const priority = declared ?? parentPriority ?? DEFAULT_PRIORITY;
    const children = parseNodes(raw.children, [...path, 'children'], priority, false);

    if (id === undefined || type === undefined || title === undefined) return undefined;
    const node: BlueprintNode = {
      id,
      type,
      title,
      priority,
      priorityDeclared: declared !== undefined,
      acceptance,
      depends_on: dependsOn,
      status,
      children,
    };
    if (rank !== undefined) node.rank = rank;
    if (description !== undefined) node.description = description;
    return node;
  };

  function parseNodes(raw: unknown, path: Path, parentPriority: Priority | undefined, required: boolean): BlueprintNode[] {
    if (raw === undefined || raw === null) {
      if (required) report('missing-field', 'Manca il campo obbligatorio nodes (una lista di nodi).', []);
      return [];
    }
    if (!Array.isArray(raw)) {
      report('invalid-structure', `${formatPath(path)} deve essere una lista di nodi.`, path);
      return [];
    }
    const out: BlueprintNode[] = [];
    raw.forEach((item, i) => {
      const node = parseNode(item, [...path, i], parentPriority);
      if (node) out.push(node);
    });
    return out;
  }

  const nodes = parseNodes(root.nodes, ['nodes'], undefined, true);

  if (diagnostics.some((d) => d.severity === 'error') || project === undefined) {
    return { diagnostics, locate };
  }
  return { blueprint: { version: SCHEMA_VERSION, project, nodes }, diagnostics, locate };
}
