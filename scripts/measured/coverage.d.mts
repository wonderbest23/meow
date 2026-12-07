import type { MeasuredEntry } from "../../lib/measured/index.mjs";
export const BASELINE_FILE: string;
export interface CoverageResult {
  files: string[];
  entries: number;
  measured: number;
  unmeasured: number;
  checked: number;
  unchecked: MeasuredEntry[];
  read: Map<string, string[]>;
  hardcoded: Record<string, Record<string, number>>;
  unknownIds: string[];
}
export function checkFiles(): string[];
export function readsOf(rel: string): Set<string>;
export function hardcodedOf(rel: string): Record<string, number>;
export function analyze(): CoverageResult;
export function growth(hardcoded: Record<string, Record<string, number>>, baseline: Record<string, Record<string, number>>): string[];
export function report(result: CoverageResult, limit?: number): string;
export const PREVIEW_DIR: string;
export function previewSizeValues(): Set<number>;
export function previewSizeLiteralsIn(text: string, values?: Set<number>): string[];
export function previewSizeLiterals(): Record<string, string[]>;
