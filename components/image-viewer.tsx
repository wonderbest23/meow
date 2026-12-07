"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Download } from "lucide-react";
import { TALK_PARTNER } from "../app/plan/talk/talk-partner";
import { useDialogFocus } from "./use-dialog-focus";
import { whenLine } from "../lib/talk/bubbles";
import styles from "./image-viewer.module.css";

/*
 * 그림 보기 화면 — 참고 앱 실측 12-11-b: 검정 전체 화면 · 위 왼쪽 ←(흰) · 가운데 2줄(보낸 이 = AI 이름 ≈17 흰 굵게 / 날짜 · 시각 ≈14 흰) · 오른쪽 ↓(저장)
 *   가운데 그림 가로 꽉 · 아래에 같은 묶음의 그림들 작은 썸네일 줄(≈42×49, 가로로 넘김, 지금 그림 강조).
 *   쓰는 곳: 대화 안 그림 카드(app/plan/talk/ArtifactCard.tsx — 이 대화의 그림들) · 보관함 '미디어'의 화면 캡처(app/plan/files/Files.tsx — 보관함 그림들)
 * 날짜 · 시각 꼴은 대화의 시각 줄과 같다(명세 01 §2-4 — lib/talk/bubbles.ts whenLine). 대입 값: 썸네일 강조 = 흰 테두리 2 · 사이 6 · 위아래 여백 12(실측 없음 — 머리줄 여백과 같게).
 * 규칙 시험: scripts/artifacts-archive.test.ts
 */
export type ViewerItem = { key: string; src: string; title: string; at: number; save: string };

export function ImageViewer({ items, start, onClose }: { items: ViewerItem[]; start: number; onClose(): void }) {
  const [index, setIndex] = useState(Math.min(Math.max(start, 0), items.length - 1));
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  const item = items[index];
  if (!item || typeof document === "undefined") return null;
  // 몸(body)에 바로 붙인다 — 대화 줄 안(움직임 · 가둠이 걸린 조상)에 두면 전체 화면이 그 상자에 갇힌다.
  // plan-ui 를 그대로 단다 — 사이트 전체 규칙(plan-ui 밖 단추 아이콘 숨김)이 ← 를 지우지 않게(앱 화면 안과 같은 바탕)
  return createPortal(<div className="plan-ui"><div ref={ref} className={styles.viewer} role="dialog" aria-modal="true" aria-label={item.title} data-image-viewer="">
    <header className={styles.head}>
      <button type="button" className={styles.icon} aria-label="닫기" onClick={onClose} data-image-viewer-back=""><ArrowLeft aria-hidden="true" /></button>
      <div className={styles.who}><b data-image-viewer-name="">{TALK_PARTNER}</b><span data-image-viewer-when="">{whenLine(item.at, null, Date.now()) ?? ""}</span></div>
      <a className={styles.icon} href={item.save} download aria-label="저장" data-image-viewer-save=""><Download aria-hidden="true" /></a>
    </header>
    <div className={styles.stage}><img src={item.src} alt={item.title} data-image-viewer-image="" /></div>
    {items.length > 1 && <nav className={styles.strip} aria-label="그림들" data-image-viewer-strip="">
      {items.map((other, at) => <button key={other.key} type="button" className={styles.thumb} aria-current={at === index ? "true" : undefined} aria-label={other.title} onClick={() => setIndex(at)}><img src={other.src} alt="" /></button>)}
    </nav>}
  </div></div>, document.body);
}
