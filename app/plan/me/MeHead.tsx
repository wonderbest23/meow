import { SubScreen } from "../my/SubScreen";

/*
 * 내 계정 제목 · 들어가는 동안 모양 — 진짜 화면(page.tsx)과 들어가는 동안(loading.tsx · app/plan/loading.tsx)이 같은 머리(← 원 + 가운데 제목, 회색 바탕)를 그린다.
 * 가벼운 파일이어야 한다('use client' 없음) — 들어가는 동안 모양이 화면 코드 묶음을 기다리지 않게(내 설정 MyHead 와 같은 까닭).
 */
export const ME_TITLE = "내 계정";

export function MeLoading() {
  return <SubScreen id="me" title={ME_TITLE} tone="gray" />;
}
