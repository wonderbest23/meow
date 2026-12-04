"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { LayoutGrid, Menu, SquarePen } from "lucide-react";
import BusinessAppChrome, { type ChromeMenu } from "../BusinessAppChrome";
import frame from "../chat/page.module.css";
import studio from "../studio/Studio.module.css";
import styles from "./talk.module.css";

/*
 * 자율 채팅의 화면 틀 — 기존 채팅(/plan/studio 의 한 칸 대화)과 같은 것을 그대로 쓴다(2026-12-04 사장님: "UIUX가 왜 기존 채팅이랑 달라?").
 *   바깥 틀 · 왼쪽 좁은 줄(메뉴 · 새 대화 · 내 사업) · 둥근 판 · 그라데이션 배경 · 메뉴 서랍: BusinessAppChrome(showRail=false · hero · rail)
 *   머리줄: 작업실 머리줄의 모양(Studio.module.css) — PC 는 48px 막대, 휴대폰은 44 원 단추 · 이름 알약 · 44 원 단추.
 *           가운데는 사업 이름이 아니라 대화 상대 이름(TALK_PARTNER) + 그 아래 상태 한 줄(status — 생각하는 중 · 웹 둘러보는 중 …). 상태 한 줄은 휴대폰 머리줄에만 둔다(손님 화면은 늘 휴대폰 폭 — 15장 휴대폰 틀. 같은 줄이 둘 생기지 않게).
 *           근거: 피클은 사업에 묶인 방이 아니라 비서와의 대화이고, 상태 한 줄은 머리줄의 이름 바로 아래에 뜬다(명세 01 §2-3 실제 흐름 [확인]). 사업 이름은 서랍 · 내 사업에 남는다.
 * 진짜 화면(Talk) · 들어가는 동안(loading) · 로그인 안내(TalkLogin)가 같은 틀을 쓴다.
 */
/** 머리줄 가운데의 대화 상대 이름 — 우리 서비스 이름(남의 캐릭터 이름 · 그림을 쓰지 않는다) */
export const TALK_PARTNER = "오늘창업";
export function TalkFrame({ title, state, sheet, busy, status, children }: { title: string; state: "empty" | "thread" | "loading" | "login"; sheet?: boolean; busy?: boolean; /** 이름 아래 상태 한 줄(없으면 이름만) */ status?: ReactNode; children?: ReactNode }) {
  const rail = (menu: ChromeMenu) => <>
    {menu.button(studio.tool, 16)}
    <a className={studio.tool} href="/plan/talk?new=1" aria-label="새 대화" title="새 대화"><SquarePen aria-hidden="true" /></a>
    <Link className={studio.tool} href="/plan?view=all" aria-label="내 사업" title="내 사업"><LayoutGrid aria-hidden="true" /></Link>
  </>;
  const bar = () => <>
    <header className={`${studio.topBar} ${styles.wideHead}`} data-focus="">
      <div className={studio.chatHead}><p className={`${studio.bizName} ${styles.wideName}`}><span className={studio.bizTitle}>{TALK_PARTNER}</span></p></div>
    </header>
    <header className={`${studio.mHead} ${styles.narrowHead}`} data-focus="">
      <Link href="/plan" className={studio.round44} aria-label="내 사업"><Menu aria-hidden="true" /></Link>
      <p className={`${studio.namePill} ${styles.narrowName}`} data-status={status ? "" : undefined}><span className={studio.bizTitle}>{TALK_PARTNER}</span>{status}</p>
      <a href="/plan/talk?new=1" className={studio.round44} aria-label="새 대화"><SquarePen aria-hidden="true" /></a>
    </header>
  </>;
  return <main className={`${frame.page} ${styles.page}`} data-talk={state} data-sheet={sheet ? "" : undefined} aria-busy={busy || undefined}>
    <BusinessAppChrome title={title} showRail={false} hero rail={rail} backHref="/plan" active="talk" topBar={bar}>
      <div className={styles.body}>{children}</div>
    </BusinessAppChrome>
  </main>;
}
