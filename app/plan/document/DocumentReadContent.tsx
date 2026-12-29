import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { StatusBadge } from "../../../components/status-badge";
import { useT } from "../../../lib/i18n/client";
import { partLabel, partNumber } from "../../../lib/plan-builder/blueprint";
import styles from "./DocumentWorkspace.module.css";

/**
 * level — 사업명 제목 단계. 작업실 칸 안에서는 2(작업실 머리줄의 사업명이 페이지의 h1이다)
 * studio — 머리줄이 있는 작업실 안. 머리줄이 사업명·상태를 이미 보여 주므로 '사업명'·큰 제목·작성 완료 칩을 빼고
 *   계획서 종류 한 줄과 사업 설명 카드만 남긴다. 내려받기는 머리줄로 올라가 넓은 화면에서는 숨기고, 좁은 화면(머리줄이 좁다)에서만 둔다.
 */
/* 예시는 목록용 꼬리표("샘플 · ", "(…)")를 떼고 사업 이름만 */
export function planDisplayName(title: string, isSample: boolean): string {
  return isSample ? title.replace(/^(?:샘플|예시)\s*·\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").trim() || title : title;
}

/**
 * pc — 작업실 PC 새 화면(1024px 이상). 칸 위 얇은 줄이 사업명·계획서 종류를 보여 주고, 사업 설명은 1장 머리로 옮겨 가므로
 *   여기서는 낭독기용 사업명 제목만 남긴다.
 */
export function DocumentReadHeading({ title, isSample, completed, identity, onDownload, compact = false, level = 1, studio = false, pc = false }: { title: string; planType: string; isSample: boolean; completed?: boolean; identity?: { headline: string; pitch: string }; onDownload?: () => void; compact?: boolean; level?: 1 | 2; studio?: boolean; pc?: boolean }) {
  const t = useT();
  // 한 줄 소개(AI 제안) — 문서를 열자마자 무슨 사업인지 알아보게 제목 바로 아래에 둔다
  /* 무엇이 사업 이름이고 무엇이 설명인지 헷갈리지 않게 각각 작은 이름표를 단다 */
  const name = planDisplayName(title, isSample), mark = isSample && <> <small>{t("sample.mark")}</small></>;
  if (studio && pc) return compact ? null : <h2 className={styles.srOnly}>{name}</h2>;
  /* 내려받기는 '작성 완료' 바로 옆에 같은 모양으로 — 아래 단추 줄에 세 개가 나란히 있던 게 어색했다(대표 요청 2026-10-17) */
  const badges = (completed || onDownload) && <div className={styles.badgeRow}>{completed && <StatusBadge tone="success" done>작성 완료</StatusBadge>}{onDownload && <button type="button" className={`${styles.completedBadge} ${styles.downloadBadge}`} onClick={onDownload}><Download size={14} aria-hidden="true" />다운로드</button>}</div>;
  if (studio) {
    const narrowDownload = onDownload && <div className={`${styles.badgeRow} ${styles.narrowOnly}`}><button type="button" className={`${styles.completedBadge} ${styles.downloadBadge}`} onClick={onDownload}><Download size={14} aria-hidden="true" />다운로드</button></div>;
    if (compact) return narrowDownload ? <div className={`${styles.compactHeading} ${styles.narrowOnly}`}>{narrowDownload}</div> : null;
    /* 사업명은 화면에서 빼되(머리줄에 있다) 낭독기에는 제목으로 남긴다 — 칸 안 제목 순서가 끊기지 않게 */
    /* 계획서 종류('일반 사업계획서') 줄은 읽는 데 필요 없어 뺀다(r37 글 점검). 예시의 이름은 문서 맨 위에 보인다(DocumentWorkspace sampleName) */
    return <header className={`${styles.heading} ${styles.studioHeading}`}>{narrowDownload}
      {!isSample && <h2 className={styles.srOnly}>{name}</h2>}
      {identity && <div className={styles.identity}><strong>{identity.headline}</strong><span>{identity.pitch}</span></div>}
    </header>;
  }
  if (compact) return badges ? <div className={styles.compactHeading}>{badges}</div> : null;
  return <header className={styles.heading}>{badges}
    <span className={styles.fieldLabel}>사업명</span>{level === 2 ? <h2 className={styles.headingTitle}>{name}{mark}</h2> : <h1>{name}{mark}</h1>}
    {identity && <><span className={styles.fieldLabel}>사업 설명</span><div className={styles.identity}><strong>{identity.headline}</strong><span>{identity.pitch}</span></div></>}
  </header>;
}

/**
 * actions — 작업실 안에서 장 머리 오른쪽 위에 붙는 작은 단추들(대화로 고치기 · 직접 고치기). 없으면 예전 그대로
 * pc — 작업실 PC 새 화면: 작은 글(장 설명) 아래 큰 제목. 맨 앞 장은 사업 한 줄 소개(lead)를 큰 제목으로, 설명을 첫 문단으로 둔다.
 * 제목은 받는 파일과 같은 '1. 문제 인식 (Problem)', 작은 글은 양식의 설명 '창업 아이템의 필요성'
 */
export function DocumentChapterHeading({ title, sub, actions, pc = false, lead }: { title: string; sub?: string; actions?: ReactNode; pc?: boolean; lead?: { headline: string; pitch: string } }) {
  const number = partNumber(title), label = partLabel(title), full = `${number ? `${number}. ` : "□ "}${title}`;
  if (pc) return <header className={styles.chapterLead} data-lead={lead ? "" : undefined}>
    <div className={styles.chapterEyebrow}><span>{lead ? full : sub ?? (number ? `${number}장` : "")}</span>{actions && <div className={styles.chapterActions} role="group" aria-label={`${label} 수정`}>{actions}</div>}</div>
    <h2>{lead ? <><span className={styles.srOnly}>{full} — </span>{lead.headline}</> : full}</h2>
    {lead?.pitch && <p className={styles.chapterPitch}>{lead.pitch}</p>}
  </header>;
  return <header className={styles.chapterHeading}>{actions ? <div className={styles.chapterHeadingTop}><span>{sub}</span><div className={styles.chapterActions} role="group" aria-label={`${label} 수정`}>{actions}</div></div> : sub && <span>{sub}</span>}<h2>{full}</h2></header>;
}

export function DocumentSectionHeading({ number, title }: { number?: string; title: string }) {
  return <h3><span>{number}</span>{title}</h3>;
}
