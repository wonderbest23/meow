import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { TalkFrame, type TalkHeadAction } from "../app/plan/talk/TalkFrame";
import type { TalkTabId } from "../app/plan/talk/TalkNav";
import { FreshAfterShow } from "./fresh-after-show";
import styles from "./talk-side-screen.module.css";

/*
 * 자율 채팅 옆 화면(둘러보기 · 내 설정)의 틀 — 대화와 같은 틀(TalkFrame: 떠 있는 머리줄 · 아래 탭 줄 · ☰ 서랍 — 참고 앱 실측 2-1)을 그대로 쓴다.
 * 서로 오가는 길은 아래 탭 줄이다(예전의 맨 위 글자 탭은 없앴다). 판 안쪽은 머리줄 아래부터 글을 놓는다 — 안쪽 생김새는 각 화면이 정한다.
 */
export type SideScreenId = TalkTabId;

export function TalkSideScreen({ title, current, tone, side, action, loading, servedAt, children }: {
  title: string; current: SideScreenId;
  /** 머리줄 오른쪽 원(실측 2-1 — 사람 탭은 사람 추가) */ action?: TalkHeadAction;
  /** 화면 바탕(위 흐림 · 앱 상태 표시줄 · 홈 막대 자리도 이 색) — 사람 · 나는 회색 #F7F7F7(실측 2-1 · 2-5) */ tone?: "white" | "gray";
  /** 판 좌우 여백 — 기본 20(예전 값). 사람 · 보관함은 실측 16 */ side?: number;
  /**
   * 들어가는 동안(각 화면 파일의 '<이름>Loading' — loading.tsx 가 그린다). 같은 틀 · 같은 제목 부품을 그려 탭을 바꾸면 제목이 바로 보이고 진짜 화면이 떠도 움직이지 않는다.
   * 예전엔 제목 없는 빈 틀이라 머리줄 · 탭 줄 사이가 하얗게 비었다(2026-12-06 운영). 규칙 시험: scripts/tab-switch-skeleton.test.ts · scripts/ui-rules.d/tab-switch-skeleton.mjs
   */
  loading?: boolean;
  /** 서버가 이 화면을 그린 때 — 서버 값을 그리는 탭 화면만. 미리 받은 화면이 오래됐으면 보인 뒤 조용히 새로 받는다(components/fresh-after-show.tsx) */
  servedAt?: number;
  children: ReactNode;
}) {
  return <TalkFrame title={title} state={loading ? "loading" : "thread"} busy={loading} tone={tone} action={action}>
    <div className={styles.scroll} data-side-screen={current}>
      <div className={styles.column} style={side === undefined ? undefined : { paddingLeft: side, paddingRight: side } as CSSProperties}>{children}</div>
    </div>
    {servedAt !== undefined && <FreshAfterShow servedAt={servedAt} />}
  </TalkFrame>;
}

/**
 * 탭 화면 큰 제목 — 둘러보기 · 사람 · 보관함 · 내 설정의 진짜 화면과 들어가는 동안 모양이 이 부품 하나를 쓴다(제목이 바로 보이고 움직이지 않게).
 *   look  ink(둘러보기 · 내 설정 — 줄 1.2) · page(사람 · 보관함 — 줄 28, data-page-title). 글자색은 둘 다 토큰 --ui-ink(밝은 화면 #000 — 이 CSS 는 토큰만 쓴다)
 *   row   사람의 제목 줄(높이 44 가운데) · spaced 내 설정(제목 아래 20)
 */
export function TalkSideTitle({ look, row, spaced, children }: { look: "ink" | "page"; row?: boolean; spaced?: boolean; children: ReactNode }) {
  const h1 = <h1 className={`${look === "ink" ? styles.titleInk : styles.titlePage}${spaced ? ` ${styles.titleSpaced}` : ""}`} data-page-title={look === "page" ? "" : undefined}>{children}</h1>;
  return row ? <div className={styles.titleRow}>{h1}</div> : h1;
}

/** 로그인하고 돌아올 주소를 실은 로그인 화면 */
const loginHref = (next: string) => `/account?next=${encodeURIComponent(next)}`;

/**
 * 로그인 전 안내 — 대화 · 옆 화면이 같이 쓰는 한 부품. 참고 앱 빈 상태 실측(10 §12-2-a): 가운데 제목 17 #4D4D4D + 검정 알약 45 × 158 · 흰 글 17.
 * 참고 앱의 그림은 두지 않는다. 설명 줄(about) · 예시 질문(examples)은 앱의 로그인 전 첫 화면만 쓴다(2026-12-21 플레이 거부 뒤) — 옆 화면 안내는 한 줄 + 단추. 값: lib/talk/measured-values-4.json · 시험 scripts/measured-values-4.test.ts
 */
export function TalkLoginGate({ line, next, label = "로그인하기", about, examples }: {
  line: string; next: string;
  /** 단추 글(기본 '로그인하기' — 앱의 로그인 전 첫 화면은 '시작하기') */ label?: string;
  /** 제목 아래 한 줄 — 앱의 로그인 전 첫 화면만(무엇을 하는 앱인지 · 2026-12-21 플레이 거부 뒤). 옆 화면 로그인 안내에는 없다 */ about?: string;
  /** 단추 아래 예시 질문 — 누르면 로그인 뒤 그 질문으로 돌아온다(next). 앱의 로그인 전 첫 화면만 */ examples?: { head: string; lines: readonly { text: string; next: string }[] };
}) {
  return <div className={styles.gate} data-talk-login-gate="">
    <h1>{line}</h1>
    {about ? <p className={styles.gateAbout} data-talk-login-about="">{about}</p> : null}
    <Link className={styles.gateButton} href={loginHref(next)}>{label}</Link>
    {examples ? <div className={styles.gateExamples} data-talk-login-examples="">
      <p className={styles.gateExamplesHead}>{examples.head}</p>
      <ul>{examples.lines.map((example) => <li key={example.text}><Link href={loginHref(example.next)}>{example.text}</Link></li>)}</ul>
    </div> : null}
  </div>;
}

/** 로그인 전 안내 한 줄 — 옆 화면 · 내 계정(/plan/me) · 예전 화면의 '로그인이 필요해요'(PlanGate)가 같은 말 */
export const SIDE_LOGIN_LINE = "로그인하면 볼 수 있어요";

/** 로그인 전 — 한 줄 + 단추 하나 */
export function TalkSideLogin({ title, next }: { title: string; next: string }) {
  return <TalkFrame title={title} state="login">
    <TalkLoginGate line={SIDE_LOGIN_LINE} next={next} />
  </TalkFrame>;
}
