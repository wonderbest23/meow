import type { ArtifactStore } from "../artifacts/store";
import type { ArtifactSummary } from "../artifacts/types";
import { cleanSalesRows, type SalesMonth } from "./ledger";
import { isLedgerHtml, LEDGER_HTML, LEDGER_ICON, LEDGER_TITLE, LEDGER_VIEW_KEY } from "./miniapp-html";
import { ledgerView } from "./view";

/*
 * 매출 장부를 어디에 두나 — 이미 있는 결과물 저장소(lib/artifacts/store.ts)의 미니앱 한 개 = 사업 하나의 매출 장부. 새 표 · 마이그레이션이 없다.
 *   찾기    이 계정 · 이 사업(planId)의 미니앱 가운데 장부 표시(LEDGER_MARK)가 있는 것. 없으면 처음 기록할 때 만든다(보관함 · 서랍에 '매출 장부')
 *   저장 칸  sales:rows = 저장된 줄(원본) · sales:view = 그 줄에서 계산한 화면 자료(미니앱이 그대로 그린다). 둘은 늘 한 번에 같이 쓴다
 *   읽기    줄은 저장소에서 읽을 때마다 다시 고른다(lib/sales/ledger.ts cleanSalesRows) — 화면 자료는 믿지 않고 줄에서 다시 만든다
 * 운영 DB 표(talk_artifacts)가 아직 없으면 저장소가 실패하고 도구는 '지금은 저장하지 못했어요'로 답한다(바꾸는 것 없음).
 * 규칙 시험: scripts/sales-ledger.test.ts
 */
export const SALES_STATE = { rows: "sales:rows", view: LEDGER_VIEW_KEY } as const;

/** 이 사업의 장부 미니앱 — 없으면 null */
export async function findLedger(store: ArtifactStore, ownerHash: string, planId: string | null): Promise<ArtifactSummary | null> {
  const items = (await store.list(ownerHash)).filter((item) => item.kind === "miniapp" && item.planId === planId).slice(0, 30);
  for (const item of items) {
    const version = await store.version(ownerHash, item.id);
    if (version?.content.kind === "miniapp" && isLedgerHtml(version.content.html)) return item;
  }
  return null;
}

/** 장부를 찾거나 만든다 — 꽉 찼으면 "full" */
export async function ensureLedger(store: ArtifactStore, ownerHash: string, planId: string | null): Promise<ArtifactSummary | "full"> {
  const found = await findLedger(store, ownerHash, planId);
  if (found) return found;
  const made = await store.create(ownerHash, { kind: "miniapp", title: LEDGER_TITLE, icon: LEDGER_ICON, planId, format: null, content: { kind: "miniapp", html: LEDGER_HTML }, note: "매출 기록" });
  return made === "full" ? "full" : made.summary;
}

/** 저장된 줄 */
export async function readLedgerRows(store: ArtifactStore, ownerHash: string, id: string): Promise<SalesMonth[]> {
  const state = await store.readState(ownerHash, id);
  try { return cleanSalesRows(JSON.parse(state?.state[SALES_STATE.rows] ?? "[]")); } catch { return []; }
}

const opId = () => `sales-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** 줄과 그 화면 자료를 한 번에 쓴다 — 저장소가 받아 적은 줄을 돌려준다(카드는 이것으로 만든다). 못 쓰면 null */
export async function writeLedgerRows(store: ArtifactStore, ownerHash: string, id: string, rows: readonly SalesMonth[]): Promise<SalesMonth[] | null> {
  const clean = cleanSalesRows(rows);
  const written = await store.writeState(ownerHash, id, [
    { op: "set", key: SALES_STATE.rows, value: JSON.stringify(clean), opId: opId() },
    { op: "set", key: SALES_STATE.view, value: JSON.stringify(ledgerView(clean)), opId: opId() },
  ]);
  if (!written || written.applied !== 2) return null;
  try { return cleanSalesRows(JSON.parse(written.state[SALES_STATE.rows] ?? "[]")); } catch { return null; }
}
