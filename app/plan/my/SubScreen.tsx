import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { ScreenBackdrop } from "../../../components/screen-backdrop";
import styles from "./my.module.css";

/*
 * 내 설정의 하위 화면 틀 — 참고 앱 실측(명세 10 의 2-1 '하위 화면 머리줄' · 2-7-2 · 2-7-3 · 9장 R-LAYOUT-3):
 *   왼쪽 ← 원 44(흰 · 테두리 #E1E1E1 · 아이콘 #4C4C4C, 왼쪽 16) + 가운데 제목 ≈19.5 굵게 #000, 아래 탭 줄 없음.
 *   바탕: 단계(권한) · 개인정보 안내는 회색 #F7F7F7, 알림은 흰색. 내용은 단추 아래 21 에서 시작(원본 캡처: 단추 끝 → 첫 카드 21).
 * ← 는 내 설정(/plan/my)으로 돌아간다(연결된 앱 › 추가 · 상세는 back 으로 연결된 앱 화면으로). 대화 화면 틀(머리줄 · 아래 탭)은 다른 가지가 맡는다 — 이 틀은 하위 화면에만 쓴다.
 */
export function SubScreen({ id, title, tone, back, children }: { id: string; title: string; tone: "gray" | "white"; /** 하위의 하위(연결된 앱 › 추가 · 상세)는 그 위 화면으로 */ back?: { href: string; label: string }; children?: ReactNode }) {
  return <main className={styles.sub} data-my-sub={id} data-tone={tone} data-screen-bg={tone}>
    <ScreenBackdrop tone={tone} />
    <header className={styles.subHead}>
      <Link href={back?.href ?? "/plan/my"} className={styles.subBack} aria-label={back?.label ?? "내 설정으로 돌아가기"} data-my-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
      <h1 className={styles.subTitle}>{title}</h1>
    </header>
    <div className={styles.subBody}>{children}</div>
  </main>;
}
