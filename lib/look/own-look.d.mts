export type OwnValue = number | string | boolean | OwnValue[] | { [key: string]: OwnValue };
export type OwnCheck =
  | { css: string; selector: string; property: string; expect: string }
  | { source: string; has?: string; lacks?: string; order?: string | string[]; all?: string; expect?: string | string[] }
  | { export: string; name: string; pick?: string; path?: string; startsWith?: boolean; includes?: boolean }
  | { i18n: string | string[] };
export interface OwnItem {
  id: string;
  screen: string;
  differs: string;
  ref: string | null;
  refNote?: string;
  value: OwnValue;
  checks: OwnCheck[];
  was?: { value: string[]; in: string[] };
}
export const OWN_LOOK: { _: string; items: OwnItem[] };
export const OWN_ITEMS: OwnItem[];
export function ownItem(id: string): OwnItem;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function own(id: string): any;
