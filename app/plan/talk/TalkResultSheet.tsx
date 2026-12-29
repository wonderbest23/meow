"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { isTypingField } from "../../../components/use-dialog-focus";
import styles from "./talk.module.css";

/*
 * 결과물 시트 — 사업계획서 · 홈페이지를 아래에서 올라오는 판에 그대로 연다(대화 카드 [열기] · 모음함의 줄이 같은 부품).
 * 화면을 떠나지 않아 닫으면 보던 자리 그대로다. 놓이는 자리: 틀의 본문 칸(position: relative) 안 — 머리줄 아래부터 그 칸 끝까지.
 * 안에는 결과만 산다 — 결제 · 탭 화면으로 가면 이 시트를 연 창이 간다(lib/talk/result-sheet.ts).
 * 열면 초점이 시트로 오고 닫으면 누른 줄로 돌아간다. 연 창이 다른 화면으로 떠나면 닫아 둔다 — 되돌아왔을 때 안이 빈 시트가 남지 않게.
 * 뒤로 단추 · Esc 는 여는 쪽이 건다(대화는 첨부 상자와 함께 하나로). 값: lib/talk/measured-values.json sheet · sheetHead(규칙 시험 scripts/measured-values.test.ts).
 */
export function TalkResultSheet({ title, href, onClose }: { title: string; href: string; onClose(): void }) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null, node = box.current;
    node?.focus({ preventScroll: true });
    const leave = () => close.current();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      const active = document.activeElement;
      // 글 칸으로는 돌려주지 않는다 — 휴대폰 자판이 다시 올라온다
      if (opener?.isConnected && !isTypingField(opener) && (!active || active === document.body || node?.contains(active))) opener.focus({ preventScroll: true });
    };
  }, []);
  return <>
    <button type="button" className={styles.scrim} aria-label="닫기" onClick={onClose} />
    <section ref={box} className={styles.sheet} role="dialog" aria-label={title} tabIndex={-1} data-talk-sheet>
      <span className={styles.sheetHandle} aria-hidden="true" data-talk-sheet-handle />
      <header><strong>{title}</strong><button type="button" className={styles.close} aria-label="닫기" onClick={onClose}><X aria-hidden="true" /></button></header>
      <iframe src={href} title={title} />
    </section>
  </>;
}
