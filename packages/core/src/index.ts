// API pubblica del core di Blueprint Plan. Nessun I/O: la mod legge e scrive i file.

import { parse } from './parse.ts';
import { hashSource, render, type RenderOptions } from './render.ts';
import type { Blueprint, Diagnostic } from './schema.ts';
import { validate } from './validate.ts';

export * from './schema.ts';
export { parse, type ParseResult, type SourcePosition } from './parse.ts';
export { validate, dependencyOrder, dependencyCycles, type DependencyOrder } from './validate.ts';
export { render, hashSource, extractSourceHash, safeSourcePath, HASH_MARKER, type RenderOptions } from './render.ts';
export { coverage, citedIds, type Coverage, type CoverageItem } from './coverage.ts';
export { advise, siblingOrder, type Advice, type AdviceOption, type AdviceResult, type AdviceRule } from './advise.ts';
export {
  CLAUDE_SCHEMA,
  CLAUDE_SYSTEM,
  MAX_REQUEST_CHARS,
  checkClaudeAnswer,
  claudePrompt,
  type ClaudeAnswer,
  type ClaudeProposal,
  type ClaudeRejected,
  type ClaudeRequest,
  type ClaudeTask,
} from './claude.ts';
export { renderArchitecture, type ArchitectureOptions } from './architecture.ts';
export {
  edit,
  suggestId,
  type EditChanges,
  type EditError,
  type EditErrorCode,
  type EditOp,
  type EditResult,
  type MoveDirection,
  type NewNode,
  type NodePatch,
} from './edit.ts';

export interface CompileResult {
  /** Vero se non ci sono errori (gli avvisi sono ammessi). */
  ok: boolean;
  blueprint?: Blueprint;
  /** Diagnostica di parse e validazione, con riga e colonna quando note. */
  diagnostics: Diagnostic[];
  /** Presente solo se `ok`. */
  markdown?: string;
  sourceHash: string;
}

/** Parse, validazione e render in un solo passo. */
export function compile(source: string, options: Omit<RenderOptions, 'sourceHash'> = {}): CompileResult {
  const sourceHash = hashSource(source);
  const parsed = parse(source);
  const diagnostics = [...parsed.diagnostics];
  if (!parsed.blueprint) return { ok: false, diagnostics, sourceHash };

  for (const diagnostic of validate(parsed.blueprint)) {
    const pos = parsed.locate(diagnostic.path);
    diagnostics.push(pos ? { ...diagnostic, line: pos.line, column: pos.column } : diagnostic);
  }
  const ok = !diagnostics.some((d) => d.severity === 'error');
  if (!ok) return { ok, blueprint: parsed.blueprint, diagnostics, sourceHash };
  return {
    ok,
    blueprint: parsed.blueprint,
    diagnostics,
    markdown: render(parsed.blueprint, { ...options, sourceHash }),
    sourceHash,
  };
}
