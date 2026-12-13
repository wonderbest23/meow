import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./talk-pill.module.css";

/*
 * 대화 카드 단추 한 벌 — 참고 앱에서 잰 단추 값만(components/talk-pill.module.css). 대화 안 우리 카드(결과물 · 값 요약 · 서류 · 본인확인 · 다시 들어왔을 때 줄)가 이것만 쓴다.
 *   tone  go(검정 실행) · no(회색 바탕 빨간 글 거절) · off(칸이 비어 아직 못 누르는 실행 — 금고형 로그인 카드 [로그인], 명세 10 §12-10 #C0C0C0 바탕 흰 글)
 *         · soft(곁 단추 — 실행도 거절도 아닌 것: 회색 바탕 검정 글 보통 굵기, 서명 카드 [내 서명 먼저 넣기] · [링크 복사])
 *   size  half(승인 카드 단추 44 — 반반 줄 안) · wide(서버 브라우저 카드 [열기] 42 — 가로 꽉)
 * 부르는 쪽은 색 · 크기를 덮지 않는다(className 은 자리용). href 면 링크(바깥 주소 · 내려받기는 download), 아니면 단추. loading 이면 누르지 못하고 aria-busy.
 * 규칙 시험: scripts/talk-card-parts.test.ts · scripts/ui-rules.mjs ⑰
 */
type Shared = { tone?: "go" | "no" | "off" | "soft"; size?: "half" | "wide"; className?: string; children: ReactNode };
type AsButton = Shared & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children" | "style"> & { href?: undefined; download?: undefined; loading?: boolean };
type AsLink = Shared & { href: string; download?: string; onClick?: () => void; loading?: undefined; "data-talk-pill-link"?: string } & Record<`data-${string}`, string | undefined>;

export function TalkPill(props: AsButton | AsLink) {
  const { tone = "go", size = "wide", className, children } = props;
  const classes = className ? `${styles.pill} ${className}` : styles.pill;
  if (props.href !== undefined) {
    const { tone: _tone, size: _size, className: _className, children: _children, href, download, loading: _loading, ...rest } = props;
    if (download !== undefined || /^https?:/.test(href)) return <a {...rest} href={href} download={download} className={classes} data-tone={tone} data-size={size} data-talk-pill="">{children}</a>;
    return <Link {...rest} href={href} className={classes} data-tone={tone} data-size={size} data-talk-pill="">{children}</Link>;
  }
  const { tone: _tone, size: _size, className: _className, children: _children, loading = false, disabled, type = "button", href: _href, download: _download, ...rest } = props;
  return <button {...rest} type={type} className={classes} data-tone={tone} data-size={size} data-talk-pill="" disabled={disabled || loading} aria-busy={loading || undefined}>{children}</button>;
}
