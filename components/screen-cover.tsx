"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import theme from "./workspace-theme.module.css";

/*
 * 화면을 덮는 창(position:fixed · inset:0 인 role="dialog")을 그리는 한 곳 — body 에 바로 붙인다.
 *
 * 덮는 창을 화면 칸 안(스크롤 상자 · 따로 쌓이는 층 — 작업실 칸 .pane 은 overflow:auto 에 나타나기 움직임이 걸려 있다)에 그리면
 * 엔진마다 다르게 보인다: 크롬은 화면 전체를 덮지만, iOS 웹킷은 스크롤 상자 안의 fixed 를 그 상자 크기로 자른다.
 * 2026-12-24 운영 앱에서 홈페이지 '완성됐어요' 창 · 고치기 창이 작업실 맨 위 줄을 덮지 못했고, 고치기 창의 도구 줄(… 닫기)은 그 줄 밑에 깔려 안 보였다.
 * body 에 붙이면 조상에 스크롤 상자 · 가두는 것(transform · filter · contain)이 없어 어느 엔진에서나 화면 전체를 덮는다.
 *
 *   plan-ui · theme.tokens  앱 화면 표식과 색 토큰(body 로 옮겨도 단추 · 색이 같다). 화면 자기 토큰은 className 으로 더한다(예: 홈페이지 .cover 의 --left-*)
 *   shown                   그 창을 띄운 칸이 지금 보이는가 — 작업실에서 다른 페이지로 가면 칸은 살아 있는 채 숨으므로, 창도 같이 숨고(hidden) 닿지 않는다(inert)
 * React 이벤트 · 문맥(context)은 그대로 띄운 화면을 따라간다(포털).
 * 규칙 시험: scripts/rule-screen-cover.test.ts · 실제 화면에서 재는 규칙 scripts/ui-rules.d/homepage-covers.mjs
 */
export function ScreenCover({ children, shown = true, className }: { children: ReactNode; shown?: boolean; className?: string }) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={`plan-ui ${theme.tokens}${className ? ` ${className}` : ""}`} data-screen-cover="" hidden={!shown} inert={!shown}>{children}</div>,
    document.body,
  );
}
