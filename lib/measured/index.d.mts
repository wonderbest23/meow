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
  /** 캡처로 둘 중 하나를 못 정한 안 잰 줄의 범위 — 화면 규칙은 이 범위로 잰다 */
  range?: [number, number];
  legacy?: { file: string; path: string; form?: string };
  /** 이 줄 대신 읽을 정본 줄 id(같은 부품 · 속성을 두 문서가 다르게 적었을 때) — 까닭은 source.note */
  supersededBy?: string;
  /** 우리가 일부러 다르게 둔 까닭(우리 파랑 · 우리 문구 · 사장님이 뺀 것 …) — 화면 대조에서 빠진다 */
  intended?: string;
  /** 같은 부품이 다른 상황에서 다른 값일 때 그 상황 이름(예: '12-9 거절 고름') — 겹침 검사 열쇠에 들어간다 */
  variant?: string;
  /** 실제 크롬에서 잴 자리 — scripts/ui-rules.d/registry-driven.mjs */
  where?: MeasuredWhere;
}
export interface MeasuredWhere { route: string; selector: string; css: string; width?: number[] }
export interface MeasuredRegistry { _: string; entries: MeasuredEntry[]; [key: string]: unknown }
export const REGISTRY: MeasuredRegistry;
export const ENTRIES: MeasuredEntry[];
export function entry(id: string): MeasuredEntry;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mv(id: string): any;
export function px(id: string): string;
export function screenEntries(screen: string): MeasuredEntry[];
export function canonical(id: string): MeasuredEntry;
export function intended(id: string): string | null;
export const MEASURE_WIDTHS: readonly number[];
export function whereEntries(): MeasuredEntry[];
export const TOLERANCE: Readonly<{ px: number; font: number; ratio: number; exact: number }>;
export function compareMeasured(e: MeasuredEntry, got: unknown): { ok: boolean; want: unknown; got: unknown };
export function legacyLeaves(data: unknown): string[];
export function checkLegacySync(): string[];
export function writeLegacy(): string[];
export function formatRegistry(registry: MeasuredRegistry): string;
