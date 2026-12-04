import Link from "next/link";
import type { ReactNode } from "react";
import { TalkFrame } from "../app/plan/talk/TalkFrame";
import { AppButton } from "./app-button";
import styles from "./talk-side-screen.module.css";

/*
 * 자율 채팅 옆 화면(둘러보기 · 내 설정)의 틀 — 기존 채팅과 같은 화면 틀(TalkFrame: 왼쪽 좁은 줄 · 둥근 판 · 머리줄)을 그대로 쓰고,
 * 판 안쪽은 채팅과 같은 가운데 기둥(PC 704 · 휴대폰 640, 안쪽 여백도 같은 값)에 글을 놓는다. 여기서 새로 정하는 틀은 없다.
 * 맨 위 세 갈래(대화 · 둘러보기 · 내 설정)로 서로 오간다.
 */
export const SIDE_SCREENS = [
  { id: "talk", label: "대화", href: "/plan/talk" },
  { id: "explore", label: "둘러보기", href: "/plan/explore" },
  { id: "my", label: "내 설정", href: "/plan/my" },
] as const;
export type SideScreenId = (typeof SIDE_SCREENS)[number]["id"];

export function TalkSideScreen({ title, current, children }: { title: string; current: SideScreenId; children: ReactNode }) {
  return <TalkFrame title={title} state="thread">
    <div className={styles.scroll} data-side-screen={current}>
      <div className={styles.column}>
        <nav className={styles.tabs} aria-label="자율 채팅 화면">
          {SIDE_SCREENS.map((screen) => <Link key={screen.id} href={screen.href} className={styles.tab} aria-current={screen.id === current ? "page" : undefined}>{screen.label}</Link>)}
        </nav>
        {children}
      </div>
    </div>
  </TalkFrame>;
}

/** 들어가는 동안 — 진짜 화면과 같은 틀을 먼저 그린다(route-loading 시험) */
export function TalkSideLoading({ title }: { title: string }) {
  return <TalkFrame title={title} state="loading" busy />;
}

/** 로그인 전 — 한 줄 + 단추 하나 */
export function TalkSideLogin({ title, next }: { title: string; next: string }) {
  return <TalkFrame title={title} state="login">
    <div className={styles.gate}>
      <h1>로그인하면 볼 수 있어요</h1>
      <AppButton as="link" href={`/account?next=${encodeURIComponent(next)}`} variant="primary">로그인하기</AppButton>
    </div>
  </TalkFrame>;
}
