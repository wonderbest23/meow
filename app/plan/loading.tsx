"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import PlanLoading from "./PlanLoading";
import ChatLoading from "./chat/loading";
import StudioLoading from "./studio/loading";
import BusinessAppChrome from "./BusinessAppChrome";
import AppFrame from "./AppFrame";
import frame from "./chat/page.module.css";
import { MeLoading } from "./me/MeHead";
import { SubScreen } from "./my/SubScreen";
import { POLICY_SCREEN_TITLE, PREFERENCES_SCREEN_TITLE } from "../../lib/prefs/settings-menu";

const noop = () => () => {};
/* 설정 쪽 화면 — 진짜 화면과 같은 머리(✕/‹ · 제목)를 먼저 그린다. 예전엔 머리 없는 빈 화면에 로딩만 보였다가 머리가 나타났다(2026-11-08 전수조사). 제목·뒤로 주소는 각 page/layout 과 같게 */
const SETTINGS: Record<string, [string, "close" | "back" | undefined, string]> = {
  "/plan/settings": ["계정 설정", "close", "/plan"],
  "/plan/settings/devices": ["기기 및 앱", "back", "/plan/settings"],
  /* 결제 — 뒤로 주소는 상품마다 다르지만 로딩 동안은 내 사업으로 */
  "/plan/pay": ["결제", undefined, "/plan"],
  "/plan/pay/result": ["결제 결과", undefined, "/plan"],
};
/* 내 설정 하위 화면 틀(SubScreen — ← 내 설정 · 가운데 제목)로 옮긴 예전 주소 — 진짜 화면과 같은 제목 · 틀로 먼저 그린다 */
const SUB_SCREENS: Record<string, [string, string]> = {
  "/plan/settings/preferences": ["preferences", PREFERENCES_SCREEN_TITLE],
  "/plan/info": ["policy", POLICY_SCREEN_TITLE],
};
const readCareTab = () => new URLSearchParams(window.location.search).get("tab") === "operations";

/**
 * 라우트 전환 로딩.
 * 화면 코드가 도착하기 전 구간은 지금까지 완전한 공백이었다 —
 * 느린 회선에서 아무 반응이 없어 멈춘 것처럼 보였다.
 * 왼쪽 사업 목록이 있는 화면은 로딩 중에도 목록을 그대로 둔다 — 홈페이지 화면만 빠져 있어
 * 오갈 때마다 목록이 사라졌다 나타나며 '유지보수' 체크가 풀린 것처럼 보였다(소유자 지적 2026-10-07).
 */
export default function Loading() {
  const pathname = usePathname();
  const care = useSyncExternalStore(noop, readCareTab, () => false);
  if (pathname === "/plan/chat" || pathname === "/plan/chat/") return <ChatLoading />;
  /* 작업실은 왼쪽 메뉴 없이 머리줄만 — 들어가는 동안 예전 화면 틀이 잠깐 보이지 않게 */
  if (pathname === "/plan/studio" || pathname === "/plan/studio/") return <StudioLoading />;
  const path = pathname.replace(/\/$/, "");
  /* 내 계정 — 진짜 화면과 같은 하위 화면 틀(← 원 + 가운데 제목, 회색 바탕). 예전 사업용 틀(AppFrame)은 쓰지 않는다 */
  if (path === "/plan/me") return <MeLoading />;
  const titles: Record<string, string> = { "/plan": "내 사업", "/plan/workspace": care ? "유지보수" : "내 사업", "/plan/document": "사업계획서", "/plan/homepage": "홈페이지", "/plan/inquiries": "손님 문의" };
  /* 첫 화면(/plan)은 진짜 화면과 같은 머리(계정 알약·아바타, PC 는 머리 없음)로 — 예전엔 '← 내 사업' 머리줄이 잠깐 보였다가 바뀌어 머리가 두 번 그려졌다(2026-11-02 전수조사) */
  if (titles[path]) return <main className={frame.page} data-plan-view={path === "/plan" ? "plans" : undefined}><BusinessAppChrome title={titles[path]} active={path === "/plan/inquiries" ? "inquiries" : path === "/plan" ? "new" : "plans"} backHref={path === "/plan" ? "/" : "/plan"} home={path === "/plan"}><PlanLoading fill variant="compact" note="화면을 불러오고 있어요" /></BusinessAppChrome></main>;
  const sub = SUB_SCREENS[path] ?? (path.startsWith("/plan/info/") ? SUB_SCREENS["/plan/info"] : undefined);
  if (sub) return <SubScreen id={sub[0]} title={sub[1]} tone="gray"><PlanLoading fill variant="compact" note="화면을 불러오고 있어요" /></SubScreen>;
  const settings = SETTINGS[path];
  if (settings) return <AppFrame title={settings[0]} settings={settings[1]} backHref={settings[2]}><PlanLoading fill variant="compact" note="화면을 불러오고 있어요" /></AppFrame>;
  /* 그 밖의 화면(프로필·계정 설정·결제 내역·이용 안내…)도 화면 한가운데 — 위에 붙어 있었다(휴대폰 앱, 2026-11-07 사장님) */
  return <PlanLoading fullPage note="화면을 불러오고 있어요" />;
}
