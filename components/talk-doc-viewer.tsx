"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { TalkSheet } from "./talk-sheet";
import { DOC_CARD_TEXT, DOC_TABLE_FIT_COLUMNS, docDisplayName, docFileHref, docSpecHref } from "../lib/artifacts/doc-card";
import { boundText } from "./bound-text";
import { cleanDocSpec, docSpecMarkdown } from "../lib/artifacts/document";
import type { DocSpec, TalkArtifactCard } from "../lib/artifacts/types";
import styles from "./talk-doc-viewer.module.css";

/*
 * 문서 보기 시트 — 참고 앱 실측(2026-12-06 측정 폴더 417 · registry doc-viewer/*): 아래 시트(위끝 61 · 막 · 모서리 · 손잡이 = 우리 아래 시트 그대로) →
 *   머리 ✕ · 파일 이름 · 저장 · 공유(원 · 테두리 실측) → 가는 줄 → 글(제목 · 글 · 목록 · 옆으로 밀리는 표).
 *   글 = 그 판의 DocSpec(GET /api/artifacts/[id]?v= — 형식과 상관없이 같은 글 한 벌). 저장 = 그 판의 파일 받기. 공유 = 파일(되면) → 글 → 복사.
 *   덮는 층은 아래 시트 부품 하나(components/talk-sheet.tsx — useDialogFocus: 뒤로 표 · Esc · 막 누르기 · 초점 가두기).
 * 규칙 시험: scripts/talk-doc-card.test.ts · 화면 규칙 scripts/ui-rules.d/doc-card.mjs
 */
type Card = Pick<TalkArtifactCard, "artifactId" | "version">;

/**
 * 문서 글 — 보기 시트와 파일 카드 미리보기(작게)가 같이 쓴다. 글은 말풍선과 같은 묶음 그리기(boundText — 짧은 괄호 무리 · 숫자 + 단위는 한 묶음)로:
 * 2026-12-10 점검 16차 23 보기 시트에서 '…매장 업무 (' / '사용자 (' 처럼 줄이 여는 괄호로 끝났다
 */
export function DocBody({ spec, tight = false }: { spec: DocSpec; /** 옆으로 밀 수 없는 자리(찾아보기 예시의 첫 화면) — 표의 칸은 낱말마다 줄을 바꿔 폭에 다 들어온다. 금액과 단위만 붙인다 */ tight?: boolean }) {
  const cellText = (cell: string) => (tight ? cell.replace(/(\d[만억천백]*) (?=[만억천백]*\s?(?:원|개|명|곳|장|일)(?![가-힣]))/g, "$1\u00a0") : boundText(cell));
  return <div className={styles.doc}>
    <h2>{boundText(spec.title)}</h2>
    {spec.sections.map((section, index) => <Fragment key={index}>
      {section.title ? <h3>{boundText(section.title)}</h3> : null}
      {section.blocks.map((block, at) => (block.type === "paragraph" ? <p key={at}>{boundText(block.text)}</p>
        : block.type === "bullets" ? <ul key={at}>{block.items.map((item, line) => <li key={line}>{boundText(item)}</li>)}</ul>
        : <div key={at} className={styles.scroller}><table data-fit={block.columns.length <= DOC_TABLE_FIT_COLUMNS ? "" : undefined}>
          <thead><tr>{block.columns.map((cell, column) => <th key={column}>{cellText(cell)}</th>)}</tr></thead>
          <tbody>{block.rows.map((row, line) => <tr key={line}>{row.map((cell, column) => <td key={column}>{cellText(cell)}</td>)}</tr>)}</tbody>
        </table></div>))}
    </Fragment>)}
  </div>;
}

export function DocViewer({ card, name, onClose }: { card: Card; name: string; onClose(): void }) {
  const [spec, setSpec] = useState<DocSpec | null | "failed">(null);
  const [note, setNote] = useState("");
  const blob = useRef<Blob | null>(null);
  const specHref = docSpecHref(card), fileHref = docFileHref(card);
  useEffect(() => {
    let alive = true;
    void fetch(specHref, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).then((body: { version?: { content?: { kind?: string; spec?: unknown } } } | null) => {
      const content = body?.version?.content;
      const cleaned = content?.kind === "document" ? cleanDocSpec(content.spec) : null;
      if (alive) setSpec(cleaned?.ok ? cleaned.spec : "failed");
    }).catch(() => { if (alive) setSpec("failed"); });
    // 파일 공유가 되는 곳이면 파일을 미리 받아 둔다 — 공유 단추를 누른 그 순간에 바로 넘겨야 한다(기다리면 공유가 막히는 곳이 있다)
    if (typeof navigator.canShare === "function") void fetch(fileHref, { cache: "no-store" }).then((response) => (response.ok ? response.blob() : null)).then((got) => { blob.current = got; }).catch(() => undefined);
    return () => { alive = false; };
  }, [specHref, fileHref]);

  const share = async () => {
    const text = spec && spec !== "failed" ? docSpecMarkdown(spec) : "";
    try {
      const got = blob.current;
      if (got) {
        const file = new File([got], name, { type: got.type });
        if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
      }
      if (!text) return;
      if (typeof navigator.share === "function") { await navigator.share({ title: name, text }); return; }
      await navigator.clipboard.writeText(text);
      setNote(DOC_CARD_TEXT.copied);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      if (text) await navigator.clipboard.writeText(text).then(() => setNote(DOC_CARD_TEXT.copied)).catch(() => undefined);
    }
  };

  // 머리의 이름은 파일 종류 꼬리('.docx')를 뗀 이름 — 받는 파일 이름(download · 공유)은 그대로(16차 23)
  const shown = docDisplayName(name);
  const head = <div className={styles.head}>
    <button type="button" className={styles.round} onClick={onClose} aria-label={DOC_CARD_TEXT.close} data-doc-viewer-close=""><X aria-hidden="true" strokeWidth={1.8} /></button>
    <p className={styles.name} data-doc-viewer-title=""><span>{shown}</span></p>
    <div className={styles.tools}>
      <a href={`${fileHref}&download=1`} download={name} className={styles.round} aria-label={DOC_CARD_TEXT.save} data-doc-viewer-save=""><Download aria-hidden="true" strokeWidth={1.8} /></a>
      <button type="button" className={styles.round} onClick={() => void share()} aria-label={DOC_CARD_TEXT.share} data-doc-viewer-share=""><Share aria-hidden="true" strokeWidth={1.8} /></button>
    </div>
  </div>;
  return <TalkSheet name="doc-viewer" title={shown} open onClose={onClose} className={styles.sheet} head={head}>
    <hr className={styles.rule} />
    <div className={styles.body} data-doc-viewer-body="">
      {note ? <p className={styles.status} role="status">{note}</p> : null}
      {spec === null ? <p className={styles.status} role="status">{DOC_CARD_TEXT.loading}</p>
        : spec === "failed" ? <p className={styles.status} role="alert">{DOC_CARD_TEXT.failed}</p>
        : <DocBody spec={spec} />}
    </div>
  </TalkSheet>;
}
