import type { ScreenElement } from "../run/types";

/*
 * 로그인 화면의 다른 길 — 아이디 찾기 · 비밀번호 찾기 · 일회용 번호 로그인 · QR 코드 로그인.
 * 따로 만든 기능이 아니라 그 사이트의 페이지다: 엔진이 로그인 화면에서 보이는 링크 · 단추 이름을 읽어 금고 카드의 보기로 싣고,
 * 손님이 고르면(카드 · 말) 그 링크를 눌러 그 페이지로 간다. 그다음 손님만 가진 것(인증번호 · 앱 승인 · 새 비밀번호)은 늘 쓰던 카드로(lib/rules/human-demands.json).
 * 사이트 이름이 든 규칙은 두지 않는다 — 낱말 표 하나(참고 앱 실측: 틀리면 '다시 입력 / 일회용 번호 / QR / 아이디·비밀번호 찾기' 가운데 고르라고 한 줄).
 * 소셜 로그인 단추(네이버 · 카카오로 로그인)는 여기 넣지 않는다 — 따로 읽어(other-way.ts socialWays) 같은 보기 줄에 이 길들 다음으로 싣는다.
 */
export type LoginWayKind = "find_id" | "find_pw" | "one_time" | "qr";
const WAYS: ReadonlyArray<{ kind: LoginWayKind; words: RegExp }> = [
  { kind: "one_time", words: /일회용\s*(번호|비밀번호|로그인)|인증\s*번호로\s*로그인|one[-\s]?time\s*(code|password|login)/i },
  { kind: "qr", words: /QR\s*(코드)?\s*(로\s*)?로그인|QR\s*code\s*(log\s*in|sign\s*in)/i },
  { kind: "find_id", words: /아이디\s*찾기|아이디를\s*잊|find\s*(my\s*)?(id|username)|forgot\s*(your\s*)?(id|username)/i },
  { kind: "find_pw", words: /비밀번호\s*(찾기|재설정)|비밀번호를\s*잊|forgot\s*(your\s*)?password|reset\s*(your\s*)?password/i },
];
export type LoginWay = { kind: LoginWayKind; label: string };

/** 로그인 화면의 다른 길(화면 순서 · 종류마다 하나 · 넷까지) — 제출 단추는 빼고 링크 · 단추만. 화면 아래(offscreen — 스크롤해야 보이는 곳)도 싣는다(고르면 엔진이 데려와 누른다) */
export function loginWays(elements: readonly ScreenElement[] | undefined): LoginWay[] {
  const out: LoginWay[] = [];
  for (const el of elements ?? []) {
    if (el.submit || (el.kind !== "link" && el.kind !== "button" && el.kind !== "other")) continue;
    const label = el.label.replace(/\s+/g, " ").trim();
    if (!label || label.length > 30) continue;
    const way = WAYS.find((item) => item.words.test(label));
    if (way && !out.some((item) => item.kind === way.kind)) out.push({ kind: way.kind, label });
  }
  return out.slice(0, 4);
}

/** 고른 보기의 글 → 다른 길의 종류(없으면 null) */
export function wayKind(label: string): LoginWayKind | null {
  return WAYS.find((item) => item.words.test(label))?.kind ?? null;
}

/** 다른 길 이름을 한 줄로 — '아이디 찾기 · QR 코드 로그인' */
export const wayNames = (ways: readonly LoginWay[]) => ways.map((way) => way.label).join(" · ");
/** 처음 카드를 낼 때 미리 알리는 덧말 — 다른 길이 보일 때만 */
export const waysHint = (ways: readonly LoginWay[]) => (ways.length ? ` 기억나지 않으면 ${wayNames(ways)} 가운데 골라 말해 주세요.` : "");
