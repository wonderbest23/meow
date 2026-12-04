import type { CSSProperties, ReactNode } from "react";
import { TalkFrame } from "../app/plan/talk/TalkFrame";
import type { TalkTabId } from "../app/plan/talk/TalkNav";
import { AppButton } from "./app-button";
import styles from "./talk-side-screen.module.css";

/*
 * 자율 채팅 옆 화면(둘러보기 · 내 설정)의 틀 — 대화와 같은 틀(TalkFrame: 떠 있는 머리줄 · 아래 탭 줄 · ☰ 서랍 — 참고 앱 실측 2-1)을 그대로 쓴다.
 * 서로 오가는 길은 아래 탭 줄이다(예전의 맨 위 글자 탭은 없앴다). 판 안쪽은 머리줄 아래부터 글을 놓는다 — 안쪽 생김새는 각 화면이 정한다.
 */
export type SideScreenId = TalkTabId;

export function TalkSideScreen({ title, current, tone, side, children }: {
  title: string; current: SideScreenId;
  /** 화면 바탕(위 흐림 · 앱 상태 표시줄 · 홈 막대 자리도 이 색) — 사람 · 나는 회색 #F7F7F7(실측 2-1 · 2-5) */ tone?: "white" | "gray";
  /** 판 좌우 여백 — 기본 20(예전 값). 사람 · 보관함은 실측 16 */ side?: number;
  children: ReactNode;
}) {
  return <TalkFrame title={title} state="thread" tone={tone}>
    <div className={styles.scroll} data-side-screen={current}>
      <div className={styles.column} style={side === undefined ? undefined : { paddingLeft: side, paddingRight: side } as CSSProperties}>{children}</div>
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
