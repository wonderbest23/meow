import type { DeclineReason } from "./config";
import { koreaTime, type SignEvent, type SignRequest } from "./domain";
import { legalCitation } from "./legal";
import type { Certificate, CertBlock } from "./pdf";

/*
 * 서명 링크의 서버 쪽 글 한 곳 — 확인서(PDF) · 대화 카드 결과 줄 · 실패 줄. 화면(app/sign · 카드)의 글은 i18n 열쇠(sign.* · integ.link*)에 있다.
 * 거짓 약속 금지: 공동인증서 서명이 아니라 일반 전자서명이라고 밝히고, 근거 조문은 lib/sign-link/legal.ts 표에 있는 것만 인용한다.
 */
export const SIGN_LINK_FAILURE_LINES = {
  bad_ticket: "이 서명 요청은 끝났어요. 다시 부탁해 주세요.",
  already: "이 카드로는 이미 서명 링크를 만들었어요.",
  daily_limit: "오늘 만들 수 있는 서명 링크를 다 썼어요. 내일 다시 채워져요.",
  no_document: "모음함에서 문서를 찾지 못했어요.",
  too_big: "문서가 너무 커서 서명 링크로 보낼 수 없어요(5MB까지).",
  bad_mark: "서명 그림 또는 이름을 다시 확인해 주세요.",
  not_found: "서명 요청을 찾지 못했어요.",
  not_waiting: "이미 끝난 서명 요청이에요.",
  save_failed: "기록을 남기지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  pdf_failed: "서명본을 만들지 못했어요. 잠시 뒤 다시 해 주세요.",
} as const;
export type SignLinkFailure = keyof typeof SIGN_LINK_FAILURE_LINES;

/** 받은 사람 쪽 실패(공개 화면) — 화면은 code 로 i18n 글을 고른다. 여기 글은 API 답의 기본 글 */
export const SIGN_PUBLIC_FAILURE = {
  gone: "없는 링크예요.",
  name_mismatch: "요청에 적힌 이름과 같게 적어 주세요.",
  no_consent: "전자서명 동의에 표시해 주세요.",
  bad_strokes: "서명을 조금 더 크게 그려 주세요.",
  doc_changed: "문서가 바뀌어 이 링크로는 서명할 수 없어요. 보낸 분께 새 링크를 받아 주세요.",
  already: "이미 끝난 요청이에요.",
  bad_reason: "까닭을 하나 골라 주세요.",
  busy: "잠시 뒤 다시 해 주세요.",
} as const;
export type SignPublicFailure = keyof typeof SIGN_PUBLIC_FAILURE;

export const SIGN_STATE_RESULT = {
  waiting: "서명을 기다리고 있어요.",
  opened: "받은 분이 링크를 열었어요. 서명을 기다리고 있어요.",
  signed: "서명이 끝났어요. 서명본을 모음함에 넣었어요.",
  signedNoSave: "서명이 끝났어요. 서명본은 카드에서 받아 주세요.",
  declined: "받은 분이 서명하지 않았어요.",
  canceled: "서명 요청을 취소했어요.",
} as const;

const DECLINE_LABEL: Record<DeclineReason, string> = { content: "내용이 달라요", not_me: "제가 서명할 문서가 아니에요", later: "나중에 할게요", other: "그 밖의 까닭" };
export const declineLabel = (reason: DeclineReason | null) => (reason ? DECLINE_LABEL[reason] : "-");
export const DEFAULT_SENDER = "오늘창업 사용자";
export const signedTitle = (title: string) => `${title} (서명본)`;

const firstAt = (events: readonly SignEvent[], kind: SignEvent["kind"]) => events.find((event) => event.kind === kind)?.at ?? null;

/** 확인서 내용 — 값은 저장된 요청 · 기록에서만(지어내지 않는다). 같은 값이면 같은 글이 나온다(서명본 지문을 다시 셀 수 있게) */
export function certificateOf(row: SignRequest, events: readonly SignEvent[]): Certificate {
  const signer = row.signerMark;
  const blocks: CertBlock[] = [
    { heading: "문서", rows: [
      { label: "문서 이름", value: row.title },
      { label: "문서 지문(SHA-256)", value: row.docHash },
      { label: "원본 크기 · 쪽 수", value: `${row.docBytes.toLocaleString("en-US")}바이트 · ${row.pages}쪽` },
      { label: "요청 번호", value: row.id },
    ] },
    { heading: "요청한 사람", rows: [
      { label: "이름", value: row.ownerMark?.name || row.senderName || DEFAULT_SENDER },
      { label: "요청 시각", value: koreaTime(row.createdAt) },
      { label: "서명 기한", value: koreaTime(row.expiresAt) },
      ...(row.ownerMark ? [
        { label: "서명 시각", value: koreaTime(row.ownerMark.at) },
        { label: "접속 IP", value: row.ownerMark.ip || "-" },
        { label: "기기 정보", value: row.ownerMark.agent || "-" },
      ] : [{ label: "서명", value: "요청한 사람은 이 링크에서 따로 서명하지 않았어요(요청 기록만)." }]),
    ], ...(row.ownerMark ? { signature: { caption: "서명", strokes: row.ownerMark.strokes } } : {}) },
    { heading: "서명한 사람", rows: [
      { label: "이름", value: signer?.name ?? row.signerName },
      { label: "열람 시각", value: koreaTime(row.openedAt ?? firstAt(events, "opened")) },
      { label: "서명 시각", value: koreaTime(signer?.at) },
      { label: "접속 IP", value: signer?.ip || "-" },
      { label: "기기 정보", value: signer?.agent || "-" },
      { label: "동의", value: "‘전자서명으로 서명하는 데 동의해요’에 표시함 · 요청에 적힌 이름과 같은 이름을 적음" },
    ], ...(signer ? { signature: { caption: "서명", strokes: signer.strokes } } : {}) },
  ];
  return {
    title: "전자서명 확인서",
    lead: "이 쪽은 오늘창업 서명 링크로 받은 서명 기록이에요. 앞쪽 원본 문서는 서명을 요청할 때의 바이트 그대로이고, 그 SHA-256 값이 아래 문서 지문과 같아요.",
    blocks,
    notes: [
      "공동인증서(옛 공인인증서) 서명이 아니라 일반 전자서명이에요. 전자서명은 전자적 형태라는 이유만으로 효력이 부인되지 않아요(" + legalCitation() + ").",
      "법으로 정한 방식(예: 등기 · 공증)이 따로 있는 문서는 이 서명만으로 안 될 수 있어요.",
      "시각은 오늘창업 서버 시각(한국 시간)이에요. 접속 IP · 기기 정보는 서명할 때 받은 값이에요.",
    ],
  };
}
