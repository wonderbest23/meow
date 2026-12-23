"use client";

import { AgentVaultLoginCard } from "../../../components/agent-vault-login-card";
import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleDashed, Compass, FileText, Globe, Inbox, ListChecks } from "lucide-react";
import { AgentApprovalCard } from "../../../components/agent-approval-card";
import approval from "../../../components/agent-approval-card.module.css";
import { AgentBrowserCard } from "../../../components/agent-browser-card";
import { AgentChoiceCard } from "../../../components/agent-choice-card";
import { AgentIdentityCard, agentIdentityAsk, IDENTITY_SAID } from "../../../components/agent-identity-card";
import { useAgentWorkRun } from "../../../components/agent-remote";
import { workOutcome } from "../../../lib/agent/remote/run-watch";
import type { AgentApproved, AgentKept, AgentRunLine } from "../../../components/agent-run-card";
import type { ShownStill } from "../../../lib/agent/remote/still";
import { StatusBadge } from "../../../components/status-badge";
import { CardTitle } from "../../../components/card-tag";
import { CARD_STATUS, cardFactLine, documentsDone, documentsTag } from "../../../lib/talk/card-text";
import { TalkPill } from "../../../components/talk-pill";
import { nativePlatform } from "../../../lib/native-app";
import { planOfferLine } from "../../../lib/talk/paid-offers";
import { APPROVAL_DECLINE } from "../../../lib/agent/run/approval";
import { TalkCompareCard } from "../../../components/talk-compare-card";
import { TalkRestCard } from "../../../components/talk-rest-cards";
import { isRestCard, type RestState } from "../../../lib/talk/cards-rest";
import { boldOnce } from "../../../lib/talk/reply-style";
import { boundText } from "../../../components/bound-text";
import { KeyValue } from "../../../components/talk-key-value";
import type { TalkCard, TalkResultKind, TalkTaskOutcome } from "../../../lib/talk/protocol";
import type { ThinkingRun } from "../../../lib/talk/thinking";
import { BROWSER_REOPEN_SAID } from "../../../lib/talk/reopen";
import type { RunEnd } from "../../../lib/talk/browser-card";
import { TalkDocumentsCard } from "./TalkDocumentsCard";
import { TalkCallCard, type CallSave } from "./TalkCall";
import { TalkContact, type ContactSave } from "./TalkContact";
import { TalkOutbound, type OutboundSave } from "./TalkOutbound";
import { TalkApply } from "./TalkApply";
import { TalkRegionCard } from "../../../components/talk-region-card";
import { TalkScheduleCard } from "./TalkScheduleCard";
import { useTaskRows } from "../agent/use-task-rows";
import { TalkSettingsCard } from "./TalkSettingsCard";
import { TalkPushAsk } from "./TalkPushAsk";
import { ArtifactCard } from "./ArtifactCard";
import { TalkLinkPreview } from "./TalkLinkPreview";
import { TalkNoticeSync } from "./TalkNoticeSync";
import styles from "./talk.module.css";

/*
 * 대화 사이에 끼는 카드 — 제목 · 한 줄 · 단추 하나. 카드는 도구 결과로만 생긴다(lib/talk/tools.ts).
 * 단추는 참고 앱에서 잰 부품만 쓴다(scripts/talk-card-parts.test.ts · ui-rules ⑰ — 파란 그라데이션 주 단추 · 흰 테두리 단추가 대화 안에 없다).
 *   결과물   우리에게만 있는 카드 — 틀은 그대로(명세 10 §7), 단추만 잰 [열기](검정 알약). [열기] → 시트(대화 위로 올라온다. 입력창은 남는다)
 *   확인     승인 카드 부품 그대로(명세 09 §5-1 — 흰 카드 r28 · 제목 '사업계획서 만들기' + 옆 상태 표(2026-12-11 — 예전 끝 줄 '상태') · [취소] 왼쪽 / [만들기] 오른쪽 · 질문은 카드 다음 말풍선).
 *            [만들기] → 기존 작성 흐름을 시작한다(사업 방향 정리 → 작성 시작). 결제 · 무료 범위 규칙은 기존 그대로 — 결제 · 로그인이 필요하면 같은 카드의 오른쪽 단추가 [결제] · [로그인]이 된다
 *   일       말 한마디로 시작한 서버 작업(도구 start_work). 시작 단추가 없다 — 카드가 나올 때 일은 이미 돌고 있다:
 *            진행 중에는 카드를 그리지 않고 걸음을 대화 안 '생각하는 중' 덩어리에 한 줄씩 적는다(onState → 일 카드의 thinking · lib/talk/thinking.ts — 2026-12-06 사장님 결정) → 사람이 필요하면 승인 요청 카드(components/agent-request-card.tsx).
 *            선택이면 선택지 카드(components/agent-choice-card.tsx), 로그인 · 화면 넘겨받기면 서버 브라우저 카드(components/agent-browser-card.tsx) — 참고 앱 실측 명세 10 §4-2 · §4-3.
 *            답한 선택지 카드 · 끝난 브라우저 카드도 대화 기록에 남는다(Talk 의 onKept — 고른 줄 ✓ + 손님 말풍선 / '만료' 모양)
 *            끝난 브라우저 카드의 [다시 열기]는 손님 대신 '브라우저를 다시 열어 줘'를 onSay 로 보낸다(본인확인 카드 · 보기 칩과 같은 길 — lib/talk/reopen.ts). 이미 말했으면(reopened) 못 누른다
 *            승인 요청이 '되돌리기 어려운 일을 해도 될까요'(approve)면 승인 카드 한 장(components/agent-approval-card.tsx — 참고 앱 실측) + 카드 다음 말풍선의 질문.
 *            답이 받아지면 그 카드는 대화 기록의 '답한 승인 카드'(회색 + ✓)로 남고 손님 말풍선이 붙는다(Talk 의 onApproved)
 *            → 끝나면 대화 안에 아무것도 남기지 않는다(명세 10 §4-4 — 끝났어요 · ✓ 줄이 없다). 결과는 AI 가 말로 전한다(Talk 가 결과 차례를 보낸다 — lib/talk/report.ts).
 *   지난 카드  마지막 일 · 값 요약 카드만 펼친다. 지난 것은 접힌 한 줄(단추 · 값 목록 없음) — 새 요청이 오면 옛 카드는 닫힌 모양(참고 앱 명세 02 §4-4 superseded)
 *            본인확인이 있는 일만 먼저 입력 카드를 한 번 거친다(이름 · 생년월일 · 휴대폰 → 봉인 금고. 이미 맡겼으면 건너뛴다) — 맡기면 화면이 일을 시작하고
 *            "본인 정보를 맡겼어요" 한마디가 대화에 나가 AI 가 남은 질문을 잇는다. 본인확인 정보는 이 파일 · 대화에 오지 않는다(components/agent-identity-card.tsx 가 받아 바로 보낸다)
 *   (예전 대화에 남은 값 요약 카드는 내용만 보인다 — 시작은 말로 한다)
 */
type Open = (sheet: { title: string; href: string }) => void;
const ICON: Record<TalkResultKind, typeof FileText> = { plan: FileText, direction: Compass, tasks: ListChecks, homepage: Globe, files: Inbox };

/** 일 카드에 적어 둘 것 — run 은 작업 서버 상태(걸음 · 상태)를 그대로 주면 Talk 가 덩어리 줄로 바꿔 적는다(lib/talk/thinking.ts workPatchOf) */
export type WorkPatch = { runId?: string; at?: number; outcome?: TalkTaskOutcome; run?: ThinkingRun };
/** 답한 승인 카드의 썸네일 — 이 기기 메모리에만 둔다(대화 기록 · 저장소에 넣지 않는다. 새로 열면 썸네일 없이 보인다) */
const APPROVAL_THUMBS = new Map<string, ShownStill>();
export const rememberApprovalThumb = (cardId: string, thumb: ShownStill) => { APPROVAL_THUMBS.set(cardId, thumb); if (APPROVAL_THUMBS.size > 20) APPROVAL_THUMBS.delete(APPROVAL_THUMBS.keys().next().value!); };
export function TalkCardView({ pushAsk = false, rest, onRestOpened, card, live, hasPlan, reopened = false, ended, onOpen, onPlanReady, onWork, onSay, onLine, onApproved, onKept, onHold, onCall, onOutbound, onContact }: { /** 연락 방법 카드의 고름 · 연 방법을 적어 둔다(app/plan/talk/TalkContact.tsx) */ onContact?: ContactSave; /** 문자 · 알림톡 · 서명 요청 카드의 답 · 결과를 적어 둔다(app/plan/talk/TalkOutbound.tsx) */ onOutbound?: OutboundSave; /** 알림 허용 질문을 그려도 되는가 — 대화 화면이 표(lib/push/ask-moment.ts)에 물은 답. 한 번 true 면 그대로 */ pushAsk?: boolean; /** 대화 카드 나머지의 상태(lib/talk/cards-rest.ts restStates) */ rest?: RestState; onRestOpened?(id: string): void; /** 전화 대행 카드의 답 · 진행을 적어 둔다(app/plan/talk/TalkCall.tsx) */ onCall?: CallSave; card: TalkCard; live: boolean; hasPlan: boolean; /** (끝난 브라우저 카드) 이 카드 뒤에 손님이 이미 다시 열어 달라고 했다 — 대화 기록에서(lib/talk/reopen.ts reopenAsked) */ reopened?: boolean; /** (브라우저 카드) 이 카드의 일이 끝났다 — 끝 상태 한 줄만, 다시 열기 없음(lib/talk/browser-card.ts browserCardEnded) */ ended?: RunEnd; onOpen: Open; onPlanReady(): void; /** 일 카드에 적어 둘 것 — 시작한 작업 번호 · 손님에게 새 일이 생긴 때 · 끝난 결과 */ onWork(cardId: string, patch: WorkPatch): void; /** 카드가 손님 대신 한마디를 대화에 보낸다(보기 칩을 누른 것과 같다) */ onSay(text: string): void; /** 돌고 있는 일의 상태 한 줄 — 머리줄로 올린다 */ onLine(line: AgentRunLine): void; /** 승인 카드에 답이 받아졌다 — 대화 기록에 남기고 손님 말풍선을 더한다 */ onApproved(card: AgentApproved): void; /** 선택지 카드에 답이 받아졌다 · 넘겨받기가 끝났다 — 대화 기록에 남긴다 */ onKept(card: AgentKept): void; /** 일 카드의 승인 · 선택을 누른 때(true) · 답이 실패한 때(false) — 그 카드가 기록에 들어갈 때까지 결과 차례를 맡아 둔다(lib/talk/kept-place.ts) */ onHold?(on: boolean): void }) {
  // 답한 승인 카드 — 단추 없이 답한 모양(회색 + ✓). 질문 말풍선도 그 아래 그대로
  if (card.kind === "approval") return <div className={styles.run} data-talk-card="approval">
    <AgentApprovalCard view={{ title: card.title, ...(card.emoji ? { emoji: card.emoji } : {}), ...(card.site ? { site: card.site } : {}), ...(APPROVAL_THUMBS.get(card.id) ? { thumb: APPROVAL_THUMBS.get(card.id) } : {}), pairs: card.pairs, verb: card.verb, question: card.question }} chosen={card.chosen} questionClassName={styles.ai} />
  </div>;
  // 답한 선택지 카드 — 고른 줄 ✓ · 나머지 흐림(못 누름). 끝난 서버 브라우저 카드 — 흐린 썸네일(이 기기 메모리의 썸네일이 있으면) · 흰 '만료됨 · 다시 열기'
  if (card.kind === "choice") return <div className={styles.run} data-talk-card="choice"><AgentChoiceCard view={{ question: card.question, options: card.options }} chosen={card.chosen} /></div>;
  if (card.kind === "schedule") return <TalkScheduleCard card={card} onKept={onKept} />;
  if (card.kind === "browser") return <div className={styles.run} data-talk-card="browser"><AgentBrowserCard title={card.title} {...(card.emoji ? { emoji: card.emoji } : {})} line={card.line} {...(APPROVAL_THUMBS.get(card.id) ? { thumb: APPROVAL_THUMBS.get(card.id) } : {})} expired {...(ended ? { ended } : { onReopen: () => onSay(BROWSER_REOPEN_SAID), reopened })} /></div>;
  // 금고형 로그인 카드가 남긴 알약(답한 뒤 · 대체된 옛 카드 — 명세 10 §12-1 · §12-13)
  if (card.kind === "vault_login") return <AgentVaultLoginCard site={card.site} state={card.state} />;
  if (card.kind === "call") return onCall ? <TalkCallCard card={card} onCall={onCall} onApproved={onApproved} onLine={onLine} /> : null;
  // 연락 방법 카드 — 확인된 방법을 나란히 · 고르면 그 방법의 확인 단계(AI 전화면 예전 전화 카드 — lib/talk/contact-card.ts)
  if (card.kind === "contact") return <TalkContact card={card} {...(onContact ? { onSave: onContact } : {})} {...(onCall ? { onCall } : {})} onApproved={onApproved} onLine={onLine} />;
  if (card.kind === "outbound") return <TalkOutbound card={card} {...(onOutbound ? { onSave: onOutbound } : {})} />;
  if (card.kind === "apply") return <TalkApply card={card} />;
  // 지역 고르기 카드 — 살아 있는 한 장만(뒤에 손님 말이 없다 · Talk 가 live 로 준다 — lib/providers/region-card.ts liveRegionCard). 고른 글은 손님 말로 간다(보기 칩과 같은 onSay 길)
  if (card.kind === "region") return live ? <div className={styles.run} data-talk-card="region"><TalkRegionCard onSay={onSay} {...(card.benefit ? { benefit: card.benefit } : {})} /></div> : null;
  // 결과물 카드(lib/artifacts/talk.ts) — 미니앱만 참고 앱 실측 12-1-f 대로. 문서 · 그림은 실측 대기(그리지 않는다)
  if (card.kind === "artifact") return <ArtifactCard card={card} />;
  // 비교 카드 — 맡긴 일의 결과가 여러 개를 견준 것(작업 서버 자료로 코드가 만든 카드, 참고 앱 실측 명세 16 §2). 단추 없음 · 상품 줄은 새 창 링크
  if (card.kind === "compare") return <div className={styles.run} data-talk-card="compare"><TalkCompareCard compare={card.compare} /></div>;
  // 결과 링크 카드 — 끝난 맡긴 일의 사이트 첫 화면 주소 하나(lib/talk/result-link.ts). 대화 글 링크 미리보기 부품 그대로 — 쪽 제목을 못 읽으면 그리지 않는다 · 누르면 앱 밖 브라우저
  if (card.kind === "link") return <div className={styles.run} data-talk-card="link"><TalkLinkPreview url={card.url} /></div>;
  // 설정 여는 카드(R6) — AI 가 바꿀 수 없는 설정을 손님이 직접 바꾸는 화면으로(lib/talk/settings-tool.ts)
  if (card.kind === "settings") return <TalkSettingsCard card={card} />;
  // 대화 카드 나머지(lib/talk/cards-rest.ts) — 답함 · 대체 상태는 Talk 가 대화 기록에서 계산해 rest 로 준다
  // 연결 카드는 바로 뒤에 '연결하면 바로 해 줄 일' 말풍선을 함께 그린다(card.then — lib/talk/connect-need.ts). 굵게는 처음 한 곳만
  if (isRestCard(card)) return <>
    <div className={styles.run} data-talk-card={card.kind}><TalkRestCard card={card} state={rest ?? { state: "waiting" }} onSay={onSay} {...(onRestOpened ? { onOpened: onRestOpened } : {})} /></div>
    {card.kind === "connections" && card.then ? <p className={styles.ai} data-talk-bubble="" data-talk-connect-then="">{boldOnce(card.then).map((piece, k) => (piece.bold ? <strong key={k}>{boundText(piece.text, "bubble")}</strong> : <Fragment key={k}>{boundText(piece.text, "bubble")}</Fragment>))}</p> : null}
  </>;
  if (card.kind === "result") return <ResultCard what={card.what} title={card.title} line={card.line} href={card.href} onOpen={onOpen} />;
  if (card.kind === "confirm-plan") return hasPlan
    ? <ResultCard what="plan" title="사업계획서" line="" href={`/plan/document?planId=${encodeURIComponent(card.planId)}`} onOpen={onOpen} />
    : <ConfirmPlanCard card={card} onPlanReady={onPlanReady} questionClassName={styles.ai} />;
  // 서류 카드도 지난 것은 접힌 한 줄(일 · 값 요약 카드와 같은 규칙 — 마지막 하나만 살아 있다)
  if (card.kind === "documents") return live ? <TalkDocumentsCard card={card} /> : <FoldedLine kind="documents" title={card.title} state={documentsTag(card.card)} done={documentsDone(card.card)} />;
  // 도는 일 카드 — 알림 지킴이(TalkNoticeSync). 알림 허용 질문(TalkPushAsk — 꺼져 있거나 이미 물었으면 아무것도 안 그림)은 끝난 일 카드 아래, 표가 '보임'이라고 한 뒤에만
  //   (lib/push/ask-moment.ts — 2026-12-06 운영: 도는 일 옆에서 바로 떠 키보드 · 진행 화면을 덮었다)
  if (card.kind === "work") return <><WorkCard card={card} live={live} onWork={onWork} onSay={onSay} onLine={onLine} onApproved={onApproved} onKept={onKept} onHold={onHold} />{live && card.runId && !card.outcome ? <TalkNoticeSync runId={card.runId} /> : null}
    {live && pushAsk && card.outcome ? <TalkPushAsk /> : null}</>;
  return <ValuesCard card={card} live={live} onOpen={onOpen} />;
}

/* ── 결과물 카드 ── 우리에게만 있는 카드라 틀은 그대로 두고(명세 10 §7), 단추만 참고 앱에서 잰 [열기](검정 알약 42 · 흰 굵은 글 16 — 서버 브라우저 카드 단추).
 *   한 줄(line)은 제목 · [열기]가 말하지 않는 사실이 있을 때만 — 이미 있는 계획서 카드의 '만들어 둔 계획서가 있어요.'는 되풀이라 빈 글(2026-12-11 · data/talk/card-text.json) */
function ResultCard({ what, title, line, href, onOpen }: { what: TalkResultKind; title: string; line: string; href: string; onOpen: Open }) {
  const Icon = ICON[what];
  return <section className={styles.card} data-talk-card="result" data-row>
    <span className={styles.cardIcon}><Icon size={20} aria-hidden="true" /></span>
    <span className={styles.cardText}><strong>{title}</strong>{cardFactLine(line) ? <small>{line}</small> : null}</span>
    {/* 보관함은 아래 탭 줄의 한 화면이라 시트가 아니라 그 탭으로 간다(시트 안에 탭 줄이 겹치지 않게) */}
    <TalkPill {...(what === "files" ? { href } : { onClick: () => onOpen({ title, href }) })}>열기</TalkPill>
  </section>;
}

/*
 * ── 확인 카드: 사업계획서 만들기 ── 비용이 큰 일이라 손님이 눌러야 시작한다. 기존 길(/api/plan/chat)을 그대로 부른다.
 * 생김새는 승인 카드 부품 그대로(명세 09 §5-1 — components/agent-approval-card.module.css): 흰 카드 · 제목 · [취소] / 동사 한 단어 · 질문은 카드 다음 말풍선. 상태는 제목 옆 작은 표(만들기 전 · 방향 정리 중 · 만드는 중 …
 * — data/talk/card-text.json status['confirm-plan'], 2026-12-11 사장님 '상태는 제목 옆 작은 표'. 예전 이름–값 '상태' 줄은 없앴다), 표가 말하지 않는 사실(1~2분 걸려요 · 결제한 뒤에 만들어요 · 실패 까닭)만 표 아래 작은 한 줄. 누르면 곧바로 답한 모양(카드 회색 · 고른 쪽 ✓ · 안 고른 쪽 짙은 회색).
 * 결제 · 로그인이 필요하거나 시작하지 못했으면 같은 카드가 다시 열리고 오른쪽 단추가 [결제] · [로그인] · [다시 만들기]가 된다(기존 흐름 그대로 — 결제 화면 · 로그인 화면으로 간다).
 */
type PlanState = { step: "idle" | "direction" | "starting" | "started" | "pay" | "login" | "failed" | "declined"; line: string };
/** 오른쪽 실행 단추 글 — 승인 카드처럼 동사 한 단어(짧은 명사구) */
const PLAN_VERB = { make: "만들기", retry: "다시 만들기", pay: "결제", login: "로그인" } as const;
const PLAN_QUESTION = "사업계획서를 지금 만들까요?";
/** 고르는 옵션 카드의 아래 줄 — 값을 쓸지는 표 한 곳(data/talk/paid-offers.json)이 기기마다 정한다(lib/talk/paid-offers.ts planOfferLine). 기기를 모르는 첫 그림은 값 없이 */
const PLAN_OFFER = planOfferLine(null);
type IntakeReply = { plan?: { coach?: { revision?: number; design?: unknown }; intake?: { job?: { status?: string; kind?: string } | null }; hasDocuments?: boolean } | null; message?: string; code?: string; started?: boolean; pay?: boolean; login?: boolean };
const INTAKE = { "content-type": "application/json", "x-business-intake": "2" };
const requestId = () => crypto.randomUUID();

function ConfirmPlanCard({ card, onPlanReady, questionClassName }: { card: Extract<TalkCard, { kind: "confirm-plan" }>; onPlanReady(): void; questionClassName: string }) {
  const router = useRouter();
  /*
   * 고르는 옵션 카드(card.optional — lib/talk/plan-optional.ts)는 표 아래 한 줄에 값을 먼저 보인다(기존 대화의 '사업계획서 만들기' 아래 줄과 같은 말 — app/plan/chat/BusinessIntake.tsx payNote).
   * 앱 안에서는 스토어가 값을 정하므로 웹 값을 적지 않는다(값 자리는 표 한 곳 data/talk/paid-offers.json — AI 글도 같은 표). 결제 화면은 [만들기]를 고른 뒤에만(아래 go — 기존 길 그대로).
   */
  const [state, setState] = useState<PlanState>({ step: "idle", line: card.optional ? PLAN_OFFER : "" });
  useEffect(() => {
    if (card.optional) setState((now) => (now.step === "idle" ? { ...now, line: planOfferLine(nativePlatform() ?? "web") } : now));
  }, [card.optional]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const set = (next: PlanState) => { if (alive.current) setState(next); };
  const query = `planId=${encodeURIComponent(card.planId)}`;
  const read = async (): Promise<IntakeReply | null> => fetch(`/api/plan/chat?${query}`, { headers: { "x-business-intake": "2" }, cache: "no-store" }).then((res) => (res.ok ? res.json() as Promise<IntakeReply> : null)).catch(() => null);
  const post = async (action: "design" | "prepare", revision: number) => {
    const res = await fetch("/api/plan/chat", { method: "POST", headers: INTAKE, body: JSON.stringify({ action, planId: card.planId, revision, requestId: requestId() }) });
    return { status: res.status, body: await res.json().catch(() => ({})) as IntakeReply };
  };

  async function make() {
    const failed = (line = "지금은 시작하지 못했어요. 잠시 뒤에 다시 눌러 주세요.") => set({ step: "failed", line });
    try {
      let now = await read();
      if (!now?.plan?.coach) return failed();
      // ① 사업 방향이 아직 없으면 먼저 정리한다(기존 대화와 같은 작업 — 1~2분)
      if (!now.plan.coach.design) {
        set({ step: "direction", line: "1~2분 걸려요." });
        const active = ["queued", "running"].includes(now.plan.intake?.job?.status ?? "");
        if (!active) { const started = await post("design", now.plan.coach.revision ?? 0); if (started.status >= 400) return failed(started.body.message); }
        for (let tries = 0; tries < 120; tries++) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          if (!alive.current) return;
          now = await read();
          if (now?.plan?.coach?.design) break;
          if (now?.plan?.intake?.job?.status === "failed") return failed("사업 방향을 정리하지 못했어요. 다시 눌러 주세요.");
        }
        if (!now?.plan?.coach?.design) return failed();
      }
      // ② 작성 시작 — 결제 전에는 첫 항목만, 그 뒤는 결제 화면으로(기존 규칙 그대로)
      set({ step: "starting", line: "" });
      const started = await post("prepare", now.plan.coach.revision ?? 0);
      if (started.body.started) { onPlanReady(); return set({ step: "started", line: "몇 분 걸려요. 여기서 계속 이야기해도 돼요." }); }
      if (started.status === 402 || started.body.pay) return set({ step: "pay", line: "나머지 항목은 결제한 뒤에 만들어요." });
      if (started.status === 401 || started.body.login) return set({ step: "login", line: "" });
      return failed(started.status >= 500 ? undefined : started.body.message);
    } catch { failed(); }
  }

  /* 답한 모양 — 만드는 중 · 시작함은 [만들기]를 고른 것, [취소]를 누르면 취소를 고른 것. 결제 · 로그인 · 실패는 다시 묻는 카드(아무것도 고르지 않음) */
  const chosen = state.step === "declined" ? "decline" : state.step === "direction" || state.step === "starting" || state.step === "started" ? "approve" : null;
  const verb = state.step === "pay" ? PLAN_VERB.pay : state.step === "login" ? PLAN_VERB.login : state.step === "failed" ? PLAN_VERB.retry : PLAN_VERB.make;
  const go = () => {
    if (chosen) return;
    if (state.step === "pay") return router.push(`/plan/pay?${query}`);
    if (state.step === "login") return router.push(`/account?next=${encodeURIComponent(`/plan/talk?${query}`)}`);
    void make();
  };
  const mark = (side: "approve" | "decline") => (chosen === side ? <span aria-hidden="true">✓ </span> : null);
  return <>
    <section className={approval.card} data-talk-card="confirm-plan" data-step={state.step} data-answered={chosen ? "" : undefined} aria-label={`${card.title} 만들기`}>
      <header className={approval.head}><strong className={approval.title} data-card-title="" role="status"><CardTitle title={`${card.title} 만들기`} tag={CARD_STATUS["confirm-plan"][state.step]} state={state.step} /></strong></header>
      {state.line ? <p className={approval.site} data-plan-line="">{boundText(state.line, undefined, { kind: "confirm-plan", role: "price" })}</p> : null}
      <div className={approval.buttons}>
        <button type="button" className={approval.no} disabled={Boolean(chosen)} data-chosen={chosen === "decline" ? "" : undefined} onClick={() => set({ step: "declined", line: "" })}>{mark("decline")}{APPROVAL_DECLINE}</button>
        <button type="button" className={approval.yes} disabled={Boolean(chosen)} data-chosen={chosen === "approve" ? "" : undefined} onClick={go} data-plan-verb={verb}>{mark("approve")}{verb}</button>
      </div>
    </section>
    <p className={questionClassName} data-agent-approval-question="">{PLAN_QUESTION}</p>
  </>;
}

/* ── 일 카드: 말 한마디로 시작한 서버 작업 ── 시작 단추가 없다. 진행은 대화 안 덩어리로(onState) → (필요할 때만) 승인 · 선택지 · 브라우저 카드 → 끝나면 아무것도 그리지 않는다(결과는 AI 가 말로) */
function WorkCard({ card, live, onWork, onSay, onLine, onApproved, onKept, onHold }: { card: Extract<TalkCard, { kind: "work" }>; live: boolean; onWork(cardId: string, patch: WorkPatch): void; onSay(text: string): void; onLine(line: AgentRunLine): void; onApproved(card: AgentApproved): void; onKept(card: AgentKept): void; onHold?(on: boolean): void }) {
  // 끝난 일 · 지난 카드는 서버 작업에 붙지 않는다(서버 작업 하나에 화면 하나)
  const active = live && !card.outcome;
  const run = useAgentWorkRun(active ? { runId: card.runId, goal: card.goal, startUrl: card.startUrl, recipeId: card.recipeId, planId: card.planId, title: card.title, ...(card.emoji ? { emoji: card.emoji } : {}) } : null, {
    onStarted: (runId) => onWork(card.id, { runId, at: Date.now() }),
    onMoment: () => onWork(card.id, { at: Date.now() }),
    // 도는 동안의 상태마다 — 새 걸음은 생각하는 중 덩어리의 한 줄이 된다(Talk 의 saveWork → workPatchOf)
    onState: (state) => onWork(card.id, { run: state }),
    // 결과 글은 기록(AI 에게 보내는 지난 대화 · 결과 차례가 실패했을 때의 한 줄)에만 적어 둔다 — 화면에는 다시 그리지 않는다
    onEnd: (state) => onWork(card.id, { at: Date.now(), outcome: workOutcome(state), run: state }),
    onLine,
    onApproved,
    onKept,
    onHold,
    onSay,
    questionClassName: styles.ai,
  });
  /*
   * 본인확인이 있는 일이고 아직 시작 전이면 — 먼저 '이미 맡겼는지'만 묻는다. 맡겼으면 곧바로 시작, 아니면 입력 카드를 한 번 보인다(누를 시작 단추는 없다).
   * 맡긴 뒤에는 일을 시작하고, 손님 대신 한마디를 대화에 보낸다 — 서버 브라우저가 일하는 동안 AI 가 그 일에 필요한 것만 잇는다.
   */
  const needsForm = active && Boolean(card.identity) && !card.runId;
  const [form, setForm] = useState(false);
  const asked = useRef(false);
  const begin = run.start;
  useEffect(() => {
    if (!needsForm || !run.enabled || asked.current) return;
    asked.current = true;
    void agentIdentityAsk().then((answer) => { if (answer === "ask") setForm(true); else void begin(); });
  }, [needsForm, run.enabled, begin]);

  if (run.card) return <div className={styles.run} data-talk-card="work" data-running>{run.card}</div>;
  if (form && card.identity && needsForm) return <AgentIdentityCard app={card.identity.app} onSaved={() => { setForm(false); void begin(); onSay(IDENTITY_SAID); }} onSkip={() => { setForm(false); void begin(); }} />;
  /*
   * 끝난 일 · 지난 일 · 시작 전에는 카드를 그리지 않는다 — 진행은 대화 안 덩어리(Talk 가 이 카드 앞에 그린다), 결과는 AI 가 말로(참고 앱 실측 4-4 · R-STATUS-1).
   * 일을 시작하지 못했을 때의 까닭 한 줄만 남긴다(말 없이 사라지지 않게).
   */
  return run.error ? <p className={styles.cardError} role="alert" data-talk-card="work">{run.error}</p> : null;
}

/* ── 접힌 한 줄 ── 끝난 일 · 지난 카드. 아이콘 · 일 이름 · 상태(끝났어요 · 멈췄어요 · 지난 일)뿐 — 단추 · 값 목록 · 결과 글이 없다 */
function FoldedLine({ kind, title, state, done = false, outcome }: { kind: "work" | "task" | "documents"; title: string; state: string; done?: boolean; outcome?: string }) {
  const Icon = done ? CircleCheck : CircleDashed;
  return <p className={styles.folded} data-talk-card={kind} data-folded="" data-outcome={outcome}>
    {/* 상태(끝났어요 · 지난 일 · 준비 n/m)는 제목 바로 뒤 같은 줄의 작은 글 — 상태 표(data-card-tag)와 같은 자리 */}
    <Icon size={16} aria-hidden="true" /><span>{title}</span><small data-card-tag={kind}>{state}</small>
  </p>;
}

/* ── (예전 대화에 남은) 값 요약 카드 ── 내용만 보인다. 시작은 말로 한다("사업자등록 해 줘") */
function ValuesCard({ card, live, onOpen }: { card: Extract<TalkCard, { kind: "task" }>; live: boolean; onOpen: Open }) {
  if (!live) return <FoldedLine kind="task" title={card.title} state={card.outcome?.status === "done" ? "끝났어요" : "지난 일"} done={card.outcome?.status === "done"} outcome={card.outcome?.status} />;
  if (card.outcome?.status === "done") return <section className={styles.card} data-talk-card="task" data-outcome="done">
    <strong data-card-title=""><CardTitle title={card.title} tag={CARD_STATUS.task.done} state="done" tone="done" /></strong>
    {cardFactLine(card.outcome.line) ? <p className={styles.cardLine}>{card.outcome.line}</p> : null}
    {card.outcome.value && <dl className={styles.result}><dt>{card.outcome.label ?? "결과"}</dt><dd><KeyValue kind="task" role="result">{card.outcome.value}</KeyValue></dd></dl>}
  </section>;
  return <section className={styles.card} data-talk-card="task">
    <strong>{card.title}</strong>
    <LiveTaskRows card={card} />
    {cardFactLine(card.outcome ? card.outcome.line : card.line) ? <p className={styles.cardLine}>{card.outcome ? card.outcome.line : card.line}</p> : null}
    <TalkPill onClick={() => onOpen({ title: card.title, href: card.href })}>넣을 내용 보기</TalkPill>
  </section>;
}

/*
 * 열린 값 요약 카드의 줄 — [넣을 내용 보기] 시트와 같은 곳에서 읽는다(useTaskRows → lib/agent/task-fields.ts: 지금 사업 + 이 기기에서 고친 값).
 * 기록에 굳힌 card.rows 는 사업을 읽기 전 · 못 읽을 때만 — 2026-12-07 카드의 상호(굳힌 값)와 시트의 상호(지금 값)가 달랐다(규칙 시험 scripts/rule-card-sheet-same-values.test.ts).
 * 접힌 지난 카드 · 끝난 카드는 사업을 읽지 않게 열린 카드에서만 그린다.
 */
function LiveTaskRows({ card }: { card: Extract<TalkCard, { kind: "task" }> }) {
  const rows = useTaskRows(card.planId, card.recipeId, card.rows);
  if (!rows.length) return null;
  return <dl className={styles.rows}>{rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd><span>{row.value}</span>{row.guess && <StatusBadge tone="neutral">짐작</StatusBadge>}</dd></div>)}</dl>;
}
