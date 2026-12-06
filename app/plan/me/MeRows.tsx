import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./PlanMe.module.css";

/*
 * 내 계정(/plan/me)의 줄 부품 — 참고 앱 '내 계정' 화면 실측(lib/measured/registry.json 의 account/*, 2026-12-06 캡처 709):
 *   회색 바탕(하위 화면 틀 SubScreen) · 흰 카드 r20 · 줄 52 · 글 안쪽 20 · 줄 이름 17 검정 · 오른쪽 값 회색 + › · 구분선은 안쪽 20 에서 20 까지.
 *   카드 사이 32(첫 카드 다음) · 16(그다음) · 카드 밖 글자 줄 35(로그아웃 · 탈퇴) · 그 사이 8.
 * 참고 앱에 없는 묶음(내 사업 · 결제 내역 · 동의)은 같은 카드 · 줄에 묶음 라벨(내 설정의 묶음 라벨 14 #949494 실측)만 얹는다.
 */
export function MeGroup({ id, title, aside, children }: { id: string; title?: string; /** 라벨 오른쪽 한 마디(개수 등) */ aside?: ReactNode; children: ReactNode }) {
  return <section id={id} className={styles.group} aria-labelledby={title ? `${id}-title` : undefined}>
    {title && <h2 id={`${id}-title`} className={styles.groupLabel}>{title}{aside ? <span className={styles.groupAside}>{aside}</span> : null}</h2>}
    {children}
  </section>;
}

export function MeCard({ children, id }: { children: ReactNode; id?: string }) {
  return <div id={id} className={styles.card} data-me-card="">{children}</div>;
}

/**
 * 줄 하나 — 이름(+ 아래 회색 한 줄) · 오른쪽 값 · 오른쪽 끝 동작. href 를 주면 줄 전체가 링크(오른쪽 끝 ›).
 * after 는 줄 아래 전체 폭(안내 한 줄 · 펼친 칸).
 */
export function MeRow({ title, sub, value, action, href, after, tone, data }: {
  title: ReactNode; sub?: ReactNode; value?: ReactNode; action?: ReactNode; href?: string; after?: ReactNode;
  /** 값 글자 색 — 끝남은 검정, 실패 · 취소는 빨강 */ tone?: "ink" | "danger";
  data?: Record<`data-${string}`, string>;
}) {
  const body = <>
    <span className={styles.rowText}>
      <span className={styles.rowTitle}>{title}</span>
      {sub ? <span className={styles.rowSub}>{sub}</span> : null}
    </span>
    {value !== undefined && value !== null ? <span className={styles.rowValue} data-tone={tone}>{value}</span> : null}
    {action}
    {href ? <ChevronRight className={styles.chev} size={20} strokeWidth={2} aria-hidden="true" /> : null}
  </>;
  return <div className={styles.rowWrap} {...data}>
    {href ? <Link href={href} className={styles.row}>{body}</Link> : <div className={styles.row}>{body}</div>}
    {after}
  </div>;
}
