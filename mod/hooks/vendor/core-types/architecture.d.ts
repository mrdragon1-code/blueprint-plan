import { type RenderOptions } from './render.ts';
import { type Blueprint } from './schema.ts';
export interface ArchitectureOptions extends RenderOptions {
    /** Il percorso di requirements.md da citare nell'intestazione. */
    requirementsPath?: string;
}
export declare function renderArchitecture(blueprint: Blueprint, options?: ArchitectureOptions): string;
