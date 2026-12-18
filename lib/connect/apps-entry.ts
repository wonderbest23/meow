import { agentBoardHref } from "../agent/links";
import { t } from "../i18n";
import { APPS_HREF } from "./apps";
import { paramsOf, talkReturnOf } from "./talk-return";

/*
 * 앱 · 서비스 연결 한 화면(/plan/my/apps)으로 들어오는 길 — 화면 주소의 값만 읽는 순수 함수(서버 화면 · 시험이 같이 쓴다).
 *   옛 주소(실행판 연결 목록)는 이 화면으로 보내기만 한다 — 주소 뒤의 값(planId · vault · id · from · asked …)을 모두 그대로 넘긴다.
 *   ← 가 가는 곳: 대화 카드에서 왔으면 그 대화(lib/connect/talk-return.ts) → 사업 번호가 있으면 그 사업의 실행판 → 아니면 내 설정.
 *   휴대폰 금고 옮기기 알림(lib/agent/vault-phone/transfer.ts transferLink)은 vault=transfer&id=… 로 온다.
 * 규칙 시험: scripts/rule-apps-one-screen.test.ts
 */
export type Search = Record<string, string | string[] | undefined>;
export type AppsBack = { href: string; label: string; to: "talk" | "board" | "my" };

/** 옛 주소 → 이 화면(주소 뒤의 값은 순서 그대로 모두) */
export function appsRedirectHref(search: Search): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(search)) for (const one of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(name, one);
  const query = params.toString();
  return query ? `${APPS_HREF}?${query}` : APPS_HREF;
}

/** ← 가 가는 곳 — 대화 → 사업의 실행판 → 내 설정 */
export function appsBackOf(search: Search): AppsBack {
  const params = paramsOf(search);
  const talk = talkReturnOf(params);
  if (talk) return { href: talk.href, label: talk.label, to: "talk" };
  const planId = params.get("planId");
  if (planId) return { href: agentBoardHref(planId), label: t("ko", "apps.back.board"), to: "board" };
  return { href: "/plan/my", label: t("ko", "apps.back.my"), to: "my" };
}

/** 휴대폰 금고 옮기기 알림의 번호(vault=transfer 일 때만) */
export function vaultTransferId(search: Search): string | null {
  const params = paramsOf(search);
  return params.get("vault") === "transfer" ? params.get("id") || null : null;
}
