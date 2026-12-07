import table from "./reference-rules.json";

/*
 * 참고 앱 운영 규칙 목록(lib/rules/reference-rules.json) 읽기.
 * 2026-12-05 사장님: "참고 앱에서 가져온 규칙도 우리한테 적용해야 해. 뼈대 자체를 우리도 구축해야 해."
 * 표의 판정(verdict)
 *   ✅ 지킴 — 코드(enforcedBy)가 있고, 그 기호를 불러 행동을 확인하는 이름 붙은 시험(guardedBy)이 매 PR 돈다
 *   ⚠ 일부 — 코드는 있으나 빠진 부분이 있거나 행동 시험이 없다
 *   ❌ 없음 — 아직 만들지 않았다
 *   🚫 따르지 않음 — 일부러 다르게 한다. whyNot 에 이유와 대신 하는 일
 * ⚠ · ❌ 수는 scripts/rules-inventory-baseline.json 보다 늘 수 없다(고치면 그 숫자를 낮춘다). 검사는 scripts/rules-inventory.test.ts.
 */
export type RuleVerdict = "✅" | "⚠" | "❌" | "🚫";
export type RuleArea = "approval" | "autonomy" | "handover" | "identity" | "status" | "retry" | "connections" | "limits" | "memory";
export type RuleGuard = { file: string; test: string };
export type ReferenceRule = {
  id: string;
  /** 명세 문서 번호와 절 — 문서는 저장소 밖(참고 앱 명세 묶음). 사장님 결정은 doc "owner" */
  source: { doc: string; section: string };
  area: RuleArea;
  /** 규칙 한 문장 */
  rule: string;
  verdict: RuleVerdict;
  /** "파일:기호" — 이 규칙을 지키는 코드 */
  enforcedBy: string[];
  /** 그 코드를 불러 행동을 확인하는 시험(파일 + rule · test · it 선언 이름 그대로 — 그 시험 안에서 enforcedBy 기호를 부른다) */
  guardedBy: RuleGuard[];
  /** 🚫 — 왜 못/안 따르는지와 대신 하는 일 */
  whyNot?: string;
  /** main 과 rule 문장이 달라졌을 때 그 까닭(같은 id 로 몰래 바꾸지 않게) */
  textChangedBecause?: string;
  /** 감사 판정과 다르게 고친 까닭 · 남은 빈 곳 */
  note?: string;
  /** 감사 보고서가 읽지 못한 문서에서 새로 찾은 줄(unread-docs) · 읽은 문서를 다시 읽어 더한 줄(reread) */
  found?: "unread-docs" | "reread";
};

export const RULE_VERDICTS: RuleVerdict[] = ["✅", "⚠", "❌", "🚫"];
export const RULE_AREAS: Record<RuleArea, string> = {
  approval: "승인",
  autonomy: "자율",
  handover: "넘겨받기",
  identity: "본인 확인 · 로그인",
  status: "상태 줄 · 보고",
  retry: "다시 하기 · 실패",
  connections: "연결 · 금고 · 직원",
  limits: "한도",
  memory: "기억 · 예약",
};

/**
 * 결정 — kind "사장님 원문" 은 text 가 사장님이 한 말 그대로(meaning 은 우리 풀이),
 * "운영 규칙(사장님 원문 아님)" 은 사장님 말이 아니라 운영 문서(source)에서 온 규칙이다.
 */
export type OwnerDecision = { id: string; date: string; kind: "사장님 원문" | "운영 규칙(사장님 원문 아님)"; text: string; meaning?: string; source?: string; /** 이 결정이 다루는 규칙 줄 id — 나빠짐 · 🚫 의 근거로 이 결정을 들 수 있는 줄 */ covers?: string[] };
type Table = { _: string; ownerDecisions: OwnerDecision[]; rules: ReferenceRule[] };
export const REFERENCE_RULES_TABLE = table as unknown as Table;
export const REFERENCE_RULES: ReferenceRule[] = REFERENCE_RULES_TABLE.rules;
export const OWNER_DECISIONS = REFERENCE_RULES_TABLE.ownerDecisions;

export function countByVerdict(rules: ReferenceRule[] = REFERENCE_RULES): Record<RuleVerdict, number> {
  const out = { "✅": 0, "⚠": 0, "❌": 0, "🚫": 0 } as Record<RuleVerdict, number>;
  for (const r of rules) out[r.verdict]++;
  return out;
}

/** "lib/a.ts:sym" → { file, symbol } */
export function splitEnforced(ref: string): { file: string; symbol: string } {
  const at = ref.lastIndexOf(":");
  return at > 0 ? { file: ref.slice(0, at), symbol: ref.slice(at + 1) } : { file: ref, symbol: "" };
}
