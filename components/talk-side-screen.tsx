import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { TalkFrame, type TalkHeadAction } from "../app/plan/talk/TalkFrame";
import type { TalkTabId } from "../app/plan/talk/TalkNav";
import styles from "./talk-side-screen.module.css";

/*
 * 자율 채팅 옆 화면(둘러보기 · 내 설정)의 틀 — 대화와 같은 틀(TalkFrame: 떠 있는 머리줄 · 아래 탭 줄 · ☰ 서랍 — 참고 앱 실측 2-1)을 그대로 쓴다.
 * 서로 오가는 길은 아래 탭 줄이다(예전의 맨 위 글자 탭은 없앴다). 판 안쪽은 머리줄 아래부터 글을 놓는다 — 안쪽 생김새는 각 화면이 정한다.
 */
export type SideScreenId = TalkTabId;

export function TalkSideScreen({ title, current, tone, side, action, children }: {
  title: string; current: SideScreenId;
  /** 머리줄 오른쪽 원(실측 2-1 — 사람 탭은 사람 추가) */ action?: TalkHeadAction;
  /** 화면 바탕(위 흐림 · 앱 상태 표시줄 · 홈 막대 자리도 이 색) — 사람 · 나는 회색 #F7F7F7(실측 2-1 · 2-5) */ tone?: "white" | "gray";
  /** 판 좌우 여백 — 기본 20(예전 값). 사람 · 보관함은 실측 16 */ side?: number;
  children: ReactNode;
}) {
  return <TalkFrame title={title} state="thread" tone={tone} action={action}>
    <div className={styles.scroll} data-side-screen={current}>
      <div className={styles.column} style={side === undefined ? undefined : { paddingLeft: side, paddingRight: side } as CSSProperties}>{children}</div>
    </div>
  </TalkFrame>;
}

/** 들어가는 동안 — 진짜 화면과 같은 틀을 먼저 그린다(route-loading 시험) */
export function TalkSideLoading({ title }: { title: string }) {
  return <TalkFrame title={title} state="loading" busy />;
}

/**
 * 로그인 전 안내 — 대화 · 옆 화면이 같이 쓰는 한 부품. 참고 앱 빈 상태 실측(10 §12-2-a): 가운데 제목 17 #4D4D4D + 검정 알약 45 × 158 · 흰 글 17.
 * 참고 앱의 그림 · 설명 줄은 두지 않는다(그림은 가져오지 않고, 우리 안내는 한 줄). 값: lib/talk/measured-values-4.json · 시험 scripts/measured-values-4.test.ts
 */
export function TalkLoginGate({ line, next, label = "로그인하기" }: { line: string; next: string; /** 단추 글(기본 '로그인하기' — 앱의 로그인 전 첫 화면은 '시작하기') */ label?: string }) {
  return <div className={styles.gate} data-talk-login-gate="">
    <h1>{line}</h1>
    <Link className={styles.gateButton} href={`/account?next=${encodeURIComponent(next)}`}>{label}</Link>
  </div>;
}

/** 로그인 전 — 한 줄 + 단추 하나 */
export function TalkSideLogin({ title, next }: { title: string; next: string }) {
  return <TalkFrame title={title} state="login">
    <TalkLoginGate line="로그인하면 볼 수 있어요" next={next} />
  </TalkFrame>;
}
