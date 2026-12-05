"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText } from "lucide-react";
import { ImageViewer, type ViewerItem } from "../../../components/image-viewer";
import { miniappHref } from "../../../lib/artifacts/archive-actions";
import type { TalkArtifactCard } from "../../../lib/artifacts/types";
import styles from "./artifact-card.module.css";

/*
 * 대화 안 결과물 카드(값: lib/artifacts/measured.ts · artifact-card.module.css).
 *   미니앱  구현(실측 12-1-f): 이모지 24 · 이름 16 · 오른쪽 끝 › — 누르면 그 미니앱 화면(실측 12-8 — app/plan/miniapp/[id])
 *   문서    구현(대입: 미니앱 카드 12-1-f 알약 그대로, 이모지 자리에 문서 아이콘 24) — 누르면 파일 열기(/api/artifacts/[id]/file)
 *   그림    구현(대입: AI 가 붙이는 페이지 캡처 그림 12-11 — 왼쪽 정렬 185×150 · 1 #E5E5E5 테두리 · 둥근 모서리 20(말풍선 실측)) — 누르면 그림 보기 화면(12-11-b)
 *           그림 보기의 썸네일 줄 = 이 대화의 그림 카드들(화면에 그려진 차례)
 * 규칙 시험: scripts/artifacts.test.ts · scripts/artifacts-archive.test.ts · scripts/ui-rules.mjs ⑯ ㉒
 */
const fileOf = (card: TalkArtifactCard) => `/api/artifacts/${encodeURIComponent(card.artifactId)}/file?v=${card.version}`;

export function ArtifactCard({ card }: { card: TalkArtifactCard }) {
  const [viewer, setViewer] = useState<{ items: ViewerItem[]; start: number } | null>(null);
  if (card.what === "miniapp") return <Link href={miniappHref(card.artifactId)} className={styles.card} aria-label={card.title} data-artifact-card="miniapp">
    <span className={styles.icon} aria-hidden="true" data-artifact-card-icon="">{card.icon ?? "📱"}</span>
    <b className={styles.title} data-artifact-card-title="">{card.title}</b>
    <svg className={styles.chevron} viewBox="0 0 4 6" aria-hidden="true" data-artifact-card-chevron=""><path d="M.6.6 3.4 3 .6 5.4" /></svg>
  </Link>;
  if (card.what === "document") return <a href={fileOf(card)} className={styles.card} aria-label={card.title} data-artifact-card="document">
    <span className={styles.icon} aria-hidden="true" data-artifact-card-icon=""><FileText className={styles.fileIcon} strokeWidth={1.6} /></span>
    <b className={styles.title} data-artifact-card-title="">{card.title}</b>
    <svg className={styles.chevron} viewBox="0 0 4 6" aria-hidden="true" data-artifact-card-chevron=""><path d="M.6.6 3.4 3 .6 5.4" /></svg>
  </a>;
  const open = (event: React.MouseEvent<HTMLButtonElement>) => {
    // 이 대화의 그림 카드들(그려진 차례) — 썸네일 줄
    const nodes = [...document.querySelectorAll<HTMLElement>('[data-artifact-card="image"]')];
    const items: ViewerItem[] = nodes.map((node) => ({ key: node.dataset.key ?? "", src: node.dataset.src ?? "", title: node.getAttribute("aria-label") ?? "", at: Number(node.dataset.at) || Date.now(), save: `${node.dataset.src ?? ""}&download=1` }));
    setViewer({ items, start: Math.max(0, nodes.indexOf(event.currentTarget)) });
  };
  return <>
    <button type="button" className={styles.image} aria-label={card.title} onClick={open} data-artifact-card="image" data-key={card.id} data-src={fileOf(card)} data-at={card.at ?? ""}>
      <img src={fileOf(card)} alt="" loading="lazy" />
    </button>
    {viewer && <ImageViewer items={viewer.items} start={viewer.start} onClose={() => setViewer(null)} />}
  </>;
}
