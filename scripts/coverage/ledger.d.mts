export const ROOT: URL;
export const LEDGER_FILE: string;
export const CONTRA_FILE: string;
export const BASELINE_FILE: string;
export const RULES_FILE: string;
export const REGISTRY_FILE: string;
export const HANDOFF_FILE: string;
export const COLUMNS: string[];
export const STATUSES: string[];
export const IMPORTANCE: string[];
export const PRIVATE_PATTERNS: [string, RegExp][];
export interface LedgerRow { id: string; doc: string; imp: string; status: string; audit: string; target: string; summary: string; reason: string; targets: string[] }
export interface Targets { rules: Map<string, string>; registry: Set<string>; registryIds: string[]; sections: Set<string> }
export interface ContradictionSide { where: string[]; says: string }
export interface Contradiction { id: string; topic: string; sides: ContradictionSide[]; rows?: string[] }
export interface Baseline { missing: Record<string, number>; contradictions: number }
export function parseLedger(text: string): { rows: LedgerRow[]; problems: string[] };
export function loadTargets(files?: { rules?: string; registry?: string; handoff?: string }): Targets;
export function pointerProblem(pointer: string, targets: Targets): string | null;
export function checkPointers(rows: LedgerRow[], targets: Targets): string[];
export function checkShape(rows: LedgerRow[]): string[];
export function checkExcluded(rows: LedgerRow[]): string[];
export function countMissing(rows: LedgerRow[]): Record<string, number>;
export function tally(rows: LedgerRow[]): Record<string, Record<string, number>>;
export function checkRatchet(missing: Record<string, number>, contradictions: number, baseline: Partial<Baseline> | null | undefined, label?: string): string[];
export function checkContradictions(list: unknown, targets: Targets): string[];
export function loadLedger(text?: string): { rows: LedgerRow[]; problems: string[] };
export function loadContradictions(text?: string): { items: Contradiction[] };
export function loadBaseline(text?: string): Baseline;
