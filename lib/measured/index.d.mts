export type MeasuredKind = "color" | "size" | "gap" | "font" | "wording" | "order" | "timing" | "other";
export type MeasuredValue = number | string | boolean | null | MeasuredValue[] | { [key: string]: MeasuredValue };
export interface MeasuredEntry {
  id: string;
  screen: string;
  element: string;
  property: string;
  kind: MeasuredKind;
  value: MeasuredValue;
  unit: string;
  source: { doc: string; section?: string; capture?: string; note?: string; alsoIn?: string[] };
  origin?: string;
  unmeasured?: true;
  legacy?: { file: string; path: string; form?: string };
}
export interface MeasuredRegistry { _: string; entries: MeasuredEntry[]; [key: string]: unknown }
export const REGISTRY: MeasuredRegistry;
export const ENTRIES: MeasuredEntry[];
export function entry(id: string): MeasuredEntry;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mv(id: string): any;
export function px(id: string): string;
export function screenEntries(screen: string): MeasuredEntry[];
export function legacyLeaves(data: unknown): string[];
export function checkLegacySync(): string[];
export function writeLegacy(): string[];
export function formatRegistry(registry: MeasuredRegistry): string;
