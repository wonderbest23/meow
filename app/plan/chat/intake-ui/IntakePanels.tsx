"use client";
import { ResourceFitDetails, resourceFitLine } from "./ResourcePanel";
import { INTAKE_JOB_TIMING } from "../../../../lib/plan-builder/intake-timing";
import { chaptersForType } from "../../../../lib/plan-builder/blueprint";
import { businessDisplayName } from "../../../../lib/plan-builder/business-name";

import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { LoadingStatus, Spinner } from "../../PlanLoading";
import { ArrowRight, ArrowUp, Check, CheckCircle2, ChevronRight, Copy, FileText, Lightbulb, ListFilter, LoaderCircle, Paperclip, PencilLine, Plus, Store, X } from "lucide-react";
import type { IntakeCommand, IntakeSnapshot, IntakeValue } from "../../../../lib/plan-builder/intake-types";
import { getIntakeQuestion, type IntakeMode, type IntakeQuestion } from "../../../../lib/plan-builder/intake-questions";
import { COACH_FIELD_LABELS, coachFieldDisplay } from "../../../../lib/plan-builder/coach-presentation";
import { amountRanges, CHIP_GROUPS, COST_RATIO_PRESETS, suggestPriceFromCost, formatWon, numberAnswer, numberPresetLabel, numberPresets, openEndPresets, periodMonths, scaledAmountRanges, stepFor, wonAnswer, wonLabel, type AmountRange } from "../../../../lib/plan-builder/intake-options";
import { answerText, assembleHybridText, hybridComplete, incompleteChoiceText, COUNT_PREFIX, candidateConflict, attachmentName, bulkCandidateIds, chipLimit, groupTitle, intakeChipSector, isFilterGroup, isHybridQuestion, isPrefillQuestion, metricNeedsCount, optionGroups, PERIOD_PRESETS, periodDates, periodDisplay, periodPresetRange, plainText, readableFinancialSummary, selectedCount, stepVisible, suggestedIntakeIndustry, summaryAnswerText, toggleChip, unmatchedPieces, withCount, type AnswerDraft, jobProgress, intakeNextStep } from "./model";
import { mentionedAnswer, mentionsSolo, undecidedHelp } from "./guidance";
import { CoachWelcome } from "../../../../components/coach-chat-ui";
import { STRUCTURE_AXES, STRUCTURE_LABELS, type BusinessStructure, type StructureAxis } from "../../../../lib/plan-builder/business-structure";
import { ksicNameHint, ksicSectorLabel } from "../../../../lib/plan-builder/ksic-hints";
import { parseWonAmount } from "../../../../lib/plan-builder/answer-number";
import { FieldGroup, FieldLabel, TextArea, TextField } from "../../../../components/app-field";
import styles from "../intake.module.css";
import { splitFactsFooter, type FactsFooter } from "../../../../lib/business-facts/footer";
import { StatusBadge } from "../../../../components/status-badge";
import { AppButton, type AppButtonSize, type AppButtonVariant } from "../../../../components/app-button";
import theme from "../../../../components/workspace-theme.module.css";
import { chatTextPreview, isGreetingOnly, questionPromptText, unitCostRanges } from "./model";
import type { QuestionSuggestions } from "./AnswerSuggestions";
import { editExamples } from "../../../../lib/plan-builder/edit-examples";
import { MessageMeta, WorkLog } from "./WorkLog";
import { FILL_NOTICE_TAIL, shapedNoticeBusiness } from "../../../../lib/plan-builder/intake-core";
import { orderTimeline, timelineTime, type TimelineEntry } from "./timeline";
import { KeyMarked } from "./key-marks";
import { designNarration, DESIGN_REVEAL_MS } from "../../../../lib/plan-builder/work-narration";
import { editFoundItem, marginLogItem } from "./work-log";
import { splitSectionEditMessage } from "../../../../lib/plan-builder/studio-plan-edit";

/* 첫 인사는 세 길(아이디어 찾기 · 생각한 사업 · 이미 운영 중) 모두에 맞는 말로 — '새로 시작해볼까요?'는 운영 중인 사장님께 맞지 않았다(2026-11-16 점검) */
export const ENTRY_GREETING = "안녕하세요! 오늘은 어떤 사업 이야기를 나눠 볼까요?";
export const ENTRY_QUESTION = "지금 어느 단계세요?";
const GREETING_TYPING_MS = 600;
const GREETING_CHAR_MS = 28;

/** 빈 새 대화의 첫 인사 — 입력 중 점이 잠깐 보인 뒤 인사가 글자 단위로 나타난다. 다 나타나면 onReady(그때 첫 질문이 따라온다). 움직임 줄이기 설정이면 바로 다 보인다. */
function CoachGreeting({ onReady }: { onReady: () => void }) {
  const [phase, setPhase] = useState<"typing" | "greeting">("typing");
  const ready = useRef(onReady); ready.current = onReady;
  const words = ENTRY_GREETING.split(" ");
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setPhase("greeting"); ready.current(); return; }
    const toGreeting = window.setTimeout(() => setPhase("greeting"), GREETING_TYPING_MS);
    const toReady = window.setTimeout(() => ready.current(), GREETING_TYPING_MS + ENTRY_GREETING.length * GREETING_CHAR_MS + 450);
    return () => { window.clearTimeout(toGreeting); window.clearTimeout(toReady); };
  }, []);
  let index = 0;
  /* 인사에는 복사 줄을 두지 않는다 — 복사할 답이 아니다(2026-11-11 사장님) */
  return <div className={styles.greeting} data-coach-greeting={phase}>
    {phase === "typing" ? <TypingBubble /> : <p>
      <span className={styles.srOnly}>{ENTRY_GREETING}</span>
      <span aria-hidden="true">{words.map((word, w) => <Fragment key={w}>{w > 0 && " "}<span data-word>{[...word].map(char => { const delay = index++ * GREETING_CHAR_MS; return <span key={delay} data-char style={{ animationDelay: `${delay}ms` }}>{char}</span>; })}</span></Fragment>)}</span>
    </p>}
  </div>;
}

export function EntryChoices({ disabled, onStart, initialMessage, coach = false, depth = "easy", aiReply }: { disabled: boolean; onStart: (mode: IntakeMode) => void; initialMessage?: string | null; coach?: boolean; aiReply?: ReactNode;
  /** 대화 방식 — 입력창 안 작은 전환(일반 | 전문가)이 고른다. 예전의 큰 카드 두 장과 입력창 잠금은 없앴다(대표 승인 2026-11-14) — 처음부터 일반 모드로 바로 적는다 */
  depth?: "easy" | "expert" }) {
  const [greeted, setGreeted] = useState(false);
  const choices = [
    { mode: "exploring" as const, label: "아이디어를 찾고 있어요", Icon: Lightbulb },
    { mode: "startup" as const, label: "생각한 사업이 있어요", Icon: FileText },
    { mode: "operating" as const, label: "사업을 운영 중이에요", Icon: Store },
  ];
  // Coach chat opens like a messenger: a short greeting, the first question as a bubble, three pills to tap.
  if (coach) return <section className={styles.chatHistory} aria-label="대화 시작" data-coach-entry>
    {/*
     * 빈 새 대화는 인사부터 — 질문 말풍선 하나만 덩그러니 떠서 허전했다(대표 피드백 2026-10-29). 입력 중 점 → 인사가 글자 단위로 나타남 →
     * 한 박자 뒤 첫 질문과 선택지. 첫 화면에서 글을 적어 들어온 경우는 내 말풍선 뒤에 바로 질문(인사는 건너뜀). 고르는 것이 단계라 질문도 단계를 묻는다(대화 기록 첫 줄과 같은 말)
     */}
    {initialMessage ? <>{/* 손님이 보낸 말마다 따로 말풍선과 답(메신저처럼) — 예전엔 두 번째 말이 첫 말풍선에 이어 붙었다(2026-11-28 사장님). 마지막 말의 답은 AI 한마디가 오면 그것, 아니면 정해진 한 줄 */}
      {initialMessage.split("\n").filter(line => line.trim()).map((line, index, lines) => <Fragment key={index}>
        <article className={styles.userMessage} data-coach-message="user"><p>{line}</p></article>
        {index === lines.length - 1 && <p className={styles.messageStatus}>이 기기에 보관 중</p>}
        {depth === "easy" && (index === lines.length - 1 && aiReply ? aiReply : <div className={styles.assistantMessage}><ChatSpeaker /><p>{isGreetingOnly(line) ? <>안녕하세요! 오늘은 어떤 사업을 해 볼까요?<br />생각하고 있는 사업을 편하게 적어 주세요.</> : <>네, 이어서 도와드릴게요.<br />어떤 사업인지 한 줄로 적어 주시면 바로 시작할게요.</>}</p></div>)}
      </Fragment>)}</> : <CoachGreeting onReady={() => setGreeted(true)} />}
    {/*
      * 일반 모드는 단계 · 업종을 고르게 하지 않고 하고 싶은 말을 바로 적게 한다(대표 결정 2026-11-14) — 적은 문장에서 업종을 찾고 나머지를 채우는 길은
      * 이미 있다(입력창에 적으면 '생각한 사업이 있어요'로 시작). 정한 사업이 없거나 이미 운영 중인 사람을 위한 길만 작은 단추로 남긴다.
      */}
    {(initialMessage || greeted) && depth === "easy" && <div className={`${styles.question} ${styles.chatQuestion}`}>
      {/* 인사 한 줄 + 입력칸만(2026-11-15 사장님: 적으라는 건지 고르라는 건지 헷갈린다) — 같은 말을 되풀이하던 질문 줄과 예시 줄은 빼고(예시는 입력칸 안내 글로), 다른 길 두 개는 작은 글 링크로 낮췄다 */}
      <h2 id="intake-entry-heading" className={styles.srOnly}>어떤 사업을 하고 싶으세요? 편하게 적어 주세요.</h2>
      <div className={styles.entryOther} role="group" aria-label="다른 시작"><button type="button" disabled={disabled} onClick={() => onStart("exploring")}>아직 정한 사업이 없어요</button><button type="button" disabled={disabled} onClick={() => onStart("operating")}>이미 운영 중이에요</button></div>
    </div>}
    {(initialMessage || greeted) && depth === "expert" && <div className={`${styles.question} ${styles.chatQuestion}`}>
      <h2 id="intake-entry-heading">{ENTRY_QUESTION}</h2>
      <div className={styles.chipRow} role="group" aria-label="대화 시작 선택지">{choices.map(({ mode, label }) => <button type="button" key={mode} className={styles.chip} disabled={disabled} onClick={() => onStart(mode)}>{label}</button>)}</div>
    </div>}
  </section>;
  return <section className={styles.entry} aria-labelledby="intake-entry-heading">
    <div id="intake-entry-heading"><CoachWelcome tagline={false} /></div>
    {initialMessage && <div className={styles.introMessage}><article className={styles.userMessage} data-coach-message="user"><p>{initialMessage}</p></article><p className={styles.messageStatus}>이 기기에 보관 중</p><div className={styles.assistantMessage}><ChatSpeaker /><p>지금 어느 단계에 계신가요?<br />이 이야기부터 이어갈게요</p></div></div>}
    <div className={styles.entryChoices} aria-label="대화 시작 선택지">{choices.map(({ mode, label, Icon }) => <button type="button" key={mode} disabled={disabled} onClick={() => onStart(mode)}><Icon size={23} aria-hidden="true" /><span>{label}</span><ChevronRight size={20} aria-hidden="true" /></button>)}</div>
  </section>;
}

/** 업종 검색은 두 글자부터, 한 글자는 완성된 한글('빵'·'꽃'·'떡')일 때만 — 조합 중인 자모('ㅂ')로는 찾지 않는다 */
const ksicSearchable = (query: string) => query.length >= 2 || /^[가-힣]$/.test(query);

export function QuestionForm({ question, snapshot, draft, editing, disabled, onChange: change, onAnswer, onCancel, inChat = false, refining = false, suggestions, coach = false, ksicQuery: composerQuery, onCarry, onComposer, cardLabel, cardFoot }: {
  question: IntakeQuestion; snapshot: IntakeSnapshot; draft: AnswerDraft; editing: boolean; disabled: boolean;
  /** `submit`: in coach chat a finished pick is sent right away, as if the send button were pressed. */
  onChange: (value: AnswerDraft, submit?: boolean) => void; onAnswer: (value: IntakeValue, unknown?: boolean, questionId?: string, extra?: { ksic?: string }) => void;
  onCancel: () => void; inChat?: boolean; refining?: boolean;
  /** 첫 사업 설명에 맞춘 AI 추천(시험 기능). 누르면 입력칸에 들어가고, 보내기 전까지는 답변이 아니다. */
  suggestions?: QuestionSuggestions;
  /** Coach chat: chips send on their own, and the composer doubles as the industry search box. */
  coach?: boolean; ksicQuery?: string;
  /** 원가 계산기에서 넣은 1개당 원가를 다음 변동비 질문의 입력칸에 미리 채워 둔다(보내기 전까지는 답변이 아니다). */
  onCarry?: (questionId: string, text: string) => void;
  /** 코치 채팅: 입력창으로 손이 가야 할 때(문장 칩의 ○○ 채우기, '직접 적을래요') 입력창에 커서를 옮긴다. */
  onComposer?: (select?: string) => void;
  /** 작업실 PC: 지금 질문을 흰 카드로 — 맨 위 작은 줄('질문 10 / 14')과 맨 아래 줄(직접 적기 안내 · 앞 질문 고치기). 없으면 예전 모양 */
  cardLabel?: string; cardFoot?: ReactNode;
}) {
  const onChange = (value: AnswerDraft) => change(value);
  const send = (value: AnswerDraft) => change(value, coach);
  const [manualIndustry, setManualIndustry] = useState(editing || draft.selected.length > 0);
  const seededPeriod = question.id === "period" ? periodDates(draft.text) : null;
  const [customPeriod, setCustomPeriod] = useState(!!seededPeriod);
  const [periodStart, setPeriodStart] = useState(seededPeriod?.[0] ?? "");
  const [periodEnd, setPeriodEnd] = useState(seededPeriod?.[1] ?? "");
  const suggested = inChat && question.id === "industry" && !editing ? suggestedIntakeIndustry(snapshot) : null;
  const showSuggested = !!suggested && !manualIndustry;
  const mention = inChat && !editing ? mentionedAnswer(snapshot, question) : null;
  const showMention = !!mention && draft.dismissedMention !== mention.key && !draft.text && !draft.selected.length && !draft.unknown;
  const undecided = undecidedHelp(question);
  const ksicCandidates = inChat && question.id === "industry" && !manualIndustry ? snapshot.ksicCandidates : [];
  /*
   * 업종 추천은 한 목록으로 — 예전엔 세부 업종 후보(펫시터·돌봄)와 큰 분류 카드('기업 서비스 · 이 업종 선택')가 함께 나와
   * 둘이 다른 답을 권했다(여정 점검 2026-10-23). 후보가 있으면 큰 카드는 숨기고 첫 후보를 추천으로 표시한다.
   */
  const suggestionCard = showSuggested && ksicCandidates.length === 0;
  const recommendFirst = showSuggested && ksicCandidates.length > 0;
  /*
   * 운영 범위: 첫 설명에 '1인 ○○ 가게'처럼 혼자 한다고 했으면 '대표자 혼자'를 미리 골라 둔다(보내지는 않는다).
   * 예전엔 이미 말한 내용을 처음부터 다시 물었다(여정 점검 2026-10-23).
   */
  const soloOption = inChat && coach && !editing && question.id === "capacity" ? (question.options ?? []).find(option => option.group === CHIP_GROUPS.people && option.label === "대표자 혼자") : undefined;
  const [soloSeeded, setSoloSeeded] = useState(false);
  useEffect(() => {
    if (soloSeeded || !soloOption || draft.selected.length || draft.text.trim() || draft.unknown || !mentionsSolo(snapshot)) return;
    setSoloSeeded(true);
    onChange({ ...draft, custom: false, unknown: false, selected: [soloOption.value], text: assembleHybridText(question, [soloOption.value]) });
    // 질문이 처음 보일 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soloOption?.value]);
  const [ownKsicQuery, setKsicQuery] = useState("");
  const ksicQuery = coach ? composerQuery ?? "" : ownKsicQuery;
  /*
   * 어떤 검색어의 결과인지, 검색이 실패했는지 같이 둔다 — 예전엔 연결이 끊겨도 '맞는 업종을 못 찾았어요'라고 했고,
   * 검색이 끝나기 전에도 같은 말이 잠깐 보였다.
   */
  const [ksicSearch, setKsicSearch] = useState<{ query: string; items: IntakeSnapshot["ksicCandidates"]; failed: boolean }>({ query: "", items: [], failed: false });
  /* 연결이 끊겨 검색이 실패했으면 다시 연결되는 순간 같은 검색어로 한 번 더 찾는다 — 예전엔 연결된 뒤에도 실패 안내가 남았다(점검 2026-10-23) */
  const [ksicRetry, setKsicRetry] = useState(0);
  useEffect(() => {
    if (!ksicSearch.failed) return;
    const retry = () => setKsicRetry(count => count + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [ksicSearch.failed]);
  useEffect(() => {
    const query = ksicQuery.trim();
    if (!inChat || question.id !== "industry" || !ksicSearchable(query)) { setKsicSearch({ query: "", items: [], failed: false }); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/plan/chat?ksic=${encodeURIComponent(query)}`, { headers: { "x-business-intake": "2" }, cache: "no-store", signal: controller.signal })
        .then(response => { if (!response.ok) throw new Error("KSIC_SEARCH_FAILED"); return response.json(); })
        .then(data => { if (!controller.signal.aborted) setKsicSearch({ query, items: Array.isArray(data?.ksicCandidates) ? data.ksicCandidates : [], failed: false }); })
        .catch(() => { if (!controller.signal.aborted) setKsicSearch({ query, items: [], failed: true }); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [ksicQuery, inChat, question.id, ksicRetry]);
  const ksicSearched = ksicSearch.query !== "" && ksicSearch.query === ksicQuery.trim();
  /* 찾은 업종이 없으면(업종이 아닌 말을 적었을 때 등) 추천 후보를 그대로 둔다 — 예전엔 추천 칩이 사라져 고를 것이 없었다(r37 휴대폰 점검) */
  const ksicShown = ksicSearchable(ksicQuery.trim()) && ksicSearch.items.length ? ksicSearch.items : ksicCandidates;
  const candidate = question.id === "candidate";
  const options = candidate ? snapshot.candidateIdeas.map(idea => ({ value: idea.id, label: idea.title })) : question.options ?? [];
  const stage = (value: IntakeValue) => send({ ...draft, text: String(value ?? ""), unknown: false });
  const commit = (value: IntakeValue) => { if (!disabled) { if (inChat) stage(value); else onAnswer(value, false, question.id); } };
  /*
   * 하나만 고르는 질문에서 화살표로 옮긴 선택은 고르기만 하고 보내지 않는다 — 보내기는 누르기·Enter·Space로.
   * 예전엔 화살표 한 번에 바로 보내져 다른 답을 살펴볼 수 없었다(접근성 점검 2026-10-22).
   */
  const arrowPick = useRef(false);
  const choose = (value: string) => {
    const selected = question.kind === "multi" ? toggleChip(question, draft.selected, value) : [value];
    const keyed = arrowPick.current;
    arrowPick.current = false;
    (question.kind === "multi" || keyed ? onChange : send)({ ...draft, custom: false, selected, unknown: false, ksic: undefined });
  };
  const sendPicked = (value: string) => send({ ...draft, custom: false, selected: [value], unknown: false, ksic: undefined });
  const radioKey = (event: ReactKeyboardEvent<HTMLInputElement>, value: string) => {
    if (event.key.startsWith("Arrow")) { arrowPick.current = true; return; }
    // 이미 고른 보기에서 Space 는 브라우저가 click 을 내지 않는다 — Enter 처럼 직접 보낸다
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); sendPicked(value); }
  };
  const choice = !draft.custom && ["single", "multi"].includes(question.kind);
  const hybrid = isHybridQuestion(question);
  const prefill = isPrefillQuestion(question);
  const numeric = question.kind === "number";
  const value = choice ? question.kind === "multi" ? draft.selected : draft.selected[0] ?? "" : draft.text.trim();
  const valid = Array.isArray(value) ? value.length > 0 : String(value).length > 0;
  const submit = (event: FormEvent) => { event.preventDefault(); if (!inChat && !disabled && valid) onAnswer(value, false, candidate && draft.custom ? "business" : question.id); };
  const hintId = `intake-hint-${question.id}`;
  const period = question.id === "period" && !choice;
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  const customPeriodValid = isoDate.test(periodStart) && isoDate.test(periodEnd) && periodStart <= periodEnd;
  const groups = optionGroups(options);
  // 예산·시간 안내는 카드마다 같은 말을 되풀이하지 않고 목록 위에 한 번만. 카드에는 판단이 있을 때(넉넉함·넘침 등)만 붙인다.
  const unknownFit = candidate ? snapshot.candidateIdeas.find(idea => idea.resourceFit && idea.resourceFit.status === "unknown")?.resourceFit : undefined;
  const revealed = (index: number) => stepVisible(question, groups, index, draft.selected);
  // A text amount question (food_beverage.averageTicket) keeps kind text but offers the ladder; picks land in draft.text with an (예상)/(실제 기록) tag.
  const sector = intakeChipSector(snapshot);
  const ticketRanges = question.kind === "text" && question.unit === "원" && !question.options?.length ? amountRanges(sector, question.id, snapshot.intake.mode) : [];
  const ticket = ticketRanges.length > 0;
  // Space price picks a basis (시간당 · 1박 · 월 멤버십) before its ladder; sales scales the monthly ladder by the reporting period.
  const basisOptions = numeric && question.options?.length ? options : [];
  const basis = basisOptions.find(option => draft.selected.includes(option.value))?.label;
  const months = question.id === "sales" ? periodMonths(answerText(snapshot.intake.answers.period?.value ?? null)) : null;
  const fullLadder = numeric && question.unit === "원" && (!basisOptions.length || basis) ? amountRanges(sector, question.id, snapshot.intake.mode, basis) : [];
  // 건당 비용 칩은 판매 가격보다 큰 범위를 뺀다(9,500원 메뉴에 '300,000원 이상'이 나왔다)
  const ladder = question.id === "structure.unitCost" ? unitCostRanges(fullLadder, snapshot) : fullLadder;
  const ranges = months && months > 1 ? scaledAmountRanges(ladder, months) : ladder;
  return <section className={`${styles.question} ${inChat ? styles.chatQuestion : ""}`} aria-labelledby="intake-question-heading" data-chat-question={inChat || undefined} data-question-card={cardLabel || cardFoot ? true : undefined}>
    {inChat && <ChatSpeaker />}
    {inChat && <span className={styles.revealTyping} aria-hidden="true"><i /><i /><i /></span>}
    {cardLabel && <p className={styles.questionCardLabel}>{cardLabel}</p>}
    {(!inChat || editing) && <div className={styles.questionMeta}>
      <span>{refining ? "선택 보완" : editing ? "답변 수정" : inChat ? "" : snapshot.coreComplete ? "선택 보완" : "기본 질문"}</span>
      {editing && <AppButton type="button" variant="text" className={styles.textButton} onClick={onCancel}>{snapshot.coreComplete ? "마무리로 돌아가기" : "현재 질문으로"}</AppButton>}
    </div>}
    <h2 id="intake-question-heading" tabIndex={-1}>{showMention ? `${question.label}, 앞서 말한 내용으로 이어갈까요?` : showSuggested ? "이 업종으로 정리할까요?" : questionPromptText(question.prompt)}</h2>
    {/* 대화의 금액 범위 칩 질문에는 보조 설명을 달지 않는다(2026-11-17 사장님: '대략 고르면 가운데 값…' 한 줄 뺌). 다른 질문의 힌트는 그대로 */}
    {question.hint && !showSuggested && !showMention && !(coach && numeric && question.unit === "원" && ladder.length > 0) && <p className={styles.questionHint}>{question.hint}</p>}
    {draft.hint && <p className={styles.draftHint}>이전 답변: {draft.hint}</p>}
    {soloSeeded && soloOption && draft.selected.includes(soloOption.value) && <p className={styles.draftHint}>앞서 혼자 한다고 하셔서 &apos;{soloOption.label}&apos;를 골라 뒀어요. 다르면 바꿔 주세요.</p>}
    <form onSubmit={submit}>
      {showMention && <div className={styles.mention} aria-label="이전 대화에서 찾은 답변">
        <blockquote>{mention.quote}</blockquote>
        <p>답변으로 쓸 내용: <strong>{mention.value}</strong></p>
        <div className={styles.suggestionActions}>
          <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={disabled} onClick={() => send({ ...draft, text: mention.value, selected: [], unknown: false, dismissedMention: mention.key })}>이 내용 선택<Check size={17} aria-hidden="true" /></AppButton>
          <AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={() => onChange({ ...draft, dismissedMention: mention.key })}>다르게 답하기</AppButton>
        </div>
      </div>}
      <div hidden={showMention}>
      {inChat && question.id === "industry" && !manualIndustry && <div className={styles.ksicCandidates} role="group" aria-label="표준산업분류 후보">
        {!coach && <FieldLabel className={styles.ksicSearch}><span className={styles.srOnly}>업종 이름으로 찾기</span><TextField type="search" value={ksicQuery} placeholder="업종 이름으로 찾기 (예: 네일, 반찬, 학원)" maxLength={80} disabled={disabled} onChange={event => setKsicQuery(event.target.value)} /></FieldLabel>}
        {/* 대화(코치)에서는 '찾은 업종이에요…' 같은 안내를 빼고 추천 칩 하나를 눈에 띄게 한다(대표 요청 2026-10-24) — 여러 업종이 섞인 경우만 알린다 */}
        {ksicShown.length > 0 && (!coach || snapshot.structure?.fallback === "compound") && <p className={styles.ksicLead}>{snapshot.structure?.fallback === "compound" ? "여러 업종이 섞여 있어요. 가장 가까운 업종을 먼저 정할까요?" : recommendFirst ? "이야기해 주신 내용과 가까운 업종이에요. 맞는 걸 눌러 주세요." : "이야기해 주신 내용과 가까운 업종이에요."}</p>}
        {ksicSearchable(ksicQuery.trim()) && ksicSearched && ksicShown.length === 0 && <p className={styles.ksicLead}>{ksicSearch.failed ? "업종 검색이 잠시 연결되지 않았어요. 아래에서 골라 주시거나 잠시 후 다시 입력해 주세요." : coach ? "맞는 업종을 못 찾았어요. 다른 이름으로 찾거나 아래에서 골라 주세요." : "맞는 업종이 없으면 아래 11개 중에서 골라도 됩니다."}</p>}
        <div className={styles.ksicChips}>{ksicShown.map((item, index) => {
          // 첫 후보에 '추천'을 단다 — 대화(코치)에서는 검색 결과도 가장 가까운 첫 후보를 추천으로 강조해 바로 누르게 한다
          const recommended = index === 0 && (coach ? ksicShown.length > 0 && !draft.ksic : recommendFirst && !ksicSearchable(ksicQuery.trim()));
          return <button key={item.code} type="button" className={styles.ksicChip} data-recommended={recommended || undefined} aria-pressed={draft.ksic === item.code} disabled={disabled} onClick={() => send({ ...draft, ...(coach ? { text: "" } : {}), custom: false, selected: [item.sector], unknown: false, ksic: item.code, ksicName: item.name })}><strong>{recommended && <b className={styles.chipTag}>추천</b>}{item.name}{ksicNameHint(item.code) && <small className={styles.ksicHint}> ({ksicNameHint(item.code)})</small>}</strong><span>{item.path.split(" › ").slice(0, 2).map(part => part.replace(/;.*$/, "")).join(" › ")}</span></button>;
        })}</div>
        {recommendFirst && <AppButton variant="text" className={styles.textButton} type="button" disabled={disabled} aria-expanded="false" aria-controls="intake-industry-options" onClick={() => setManualIndustry(true)}><ListFilter size={16} aria-hidden="true" />목록에 없으면 직접 선택하기</AppButton>}
      </div>}
      {suggestionCard && <div className={styles.industrySuggestion} role="group" aria-label="추천 업종">
        <p className={styles.suggestionReason}>입력하신 사업 내용을 보면 이 업종에 가까워 보여요. 맞는지 확인해 주세요.</p>
        <div className={styles.suggestedIndustry}><CheckCircle2 size={23} aria-hidden="true" /><strong>{suggested.label}</strong></div>
        <div className={styles.suggestionActions}>
          <AppButton variant="primary" className={styles.primaryButton} type="button" disabled={disabled} aria-pressed={draft.selected.includes(suggested.value)} onClick={() => send({ ...draft, custom: false, selected: [suggested.value], unknown: false, ksic: undefined })}>이 업종 선택<Check size={17} aria-hidden="true" /></AppButton>
          <AppButton variant="text" className={styles.textButton} type="button" disabled={disabled} aria-expanded="false" aria-controls="intake-industry-options" onClick={() => setManualIndustry(true)}><ListFilter size={16} aria-hidden="true" />직접 선택하기</AppButton>
        </div>
      </div>}
      {suggested && manualIndustry && <AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={() => setManualIndustry(false)}>추천 업종 보기</AppButton>}
      {choice && !showSuggested && unknownFit && <p className={styles.fitNote}>{resourceFitLine(unknownFit)}</p>}
      {choice && !showSuggested && groups.map((group, index) => revealed(index) && <fieldset key={group.name ?? index} id={question.id === "industry" ? "intake-industry-options" : undefined} className={styles.options} data-step={groups.length > 1 ? index + 1 : undefined}>
        <legend className={groups.length > 1 && group.name ? styles.stepLegend : styles.srOnly}>{groups.length > 1 && group.name ? groupTitle(group.name) : question.label}</legend>
        {group.options.map(option => {
          const idea = candidate ? snapshot.candidateIdeas.find(item => item.id === option.value) : undefined;
          return <div key={option.value} className={idea ? styles.ideaOption : undefined} data-selected={draft.selected.includes(option.value)}><label className={styles.option} data-selected={draft.selected.includes(option.value)}>
            <input type={question.kind === "multi" ? "checkbox" : "radio"} name={`intake-${question.id}`} value={option.value} checked={draft.selected.includes(option.value)} disabled={inChat && disabled} onChange={() => choose(option.value)}
              {...coach && question.kind === "single" ? {
                onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => radioKey(event, option.value),
                onKeyUp: () => { arrowPick.current = false; },
                // 이미 골라 둔 답을 다시 누르거나 Space를 누르면 바뀌는 게 없어 change가 오지 않는다 — 그때 보낸다
                onClick: () => { if (!arrowPick.current && draft.selected.includes(option.value)) sendPicked(option.value); },
              } : {}} />
            <span><strong>{option.label}</strong>{option.hint && <small className={styles.optionHint}>{option.hint}</small>}{idea && <><span className={styles.optionDescription}>{chatTextPreview(idea.description) ?? idea.description}</span>{idea.resourceFit?.status !== "unknown" && <ResourceFitDetails fit={idea.resourceFit} compact />}{idea.retained && <small>앞서 고른 사업이에요 · 바뀐 조건에 맞는지 한 번 더 봐 주세요</small>}</>}</span>
          </label>{idea && <details className={styles.disclosure}><summary>{option.label} 자세히 보기</summary><p>{idea.description}</p>{idea.reasons.length > 0 && <p className={styles.optionReason}>{idea.reasons.join(" · ")}</p>}{idea.cautions.length > 0 && <p className={styles.optionCaution}>미리 알아 둘 점: {idea.cautions.join(" ")}</p>}<ResourceFitDetails fit={idea.resourceFit} /></details>}</div>;
        })}
      </fieldset>)}
      {/* 여러 개 고르는 질문은 입력창의 보내기 하나로 보낸다(소유자 결정 2026-10-09) — 칩 옆 '다 골랐어요'를 두면 보낼 곳이 둘이라 헷갈렸다 */}
      {coach && choice && question.kind === "multi" && draft.selected.length > 0 && <p className={styles.multiSendHint} role="status">다 고르면 ↑ 보내기를 눌러 주세요</p>}
      {candidate && (inChat
        /* 선택지 칩과 같은 모양이면 사업 하나로 보인다 — '잘 모르겠어요'처럼 밑줄 글자 단추로(전수조사 2026-11-04) */
        ? <button type="button" className={styles.unknownChoice} aria-pressed={draft.custom} disabled={disabled} onClick={() => { onChange({ ...draft, custom: !draft.custom, selected: [], unknown: false, ksic: undefined }); if (!draft.custom) onComposer?.(); }}><strong>직접 적을래요</strong></button>
        : <label className={styles.customToggle}><input type="checkbox" checked={draft.custom} onChange={event => onChange({ ...draft, custom: event.target.checked, selected: [], unknown: false, ksic: undefined })} />직접 생각한 사업 적기</label>)}
      {hybrid && <HybridChips question={question} draft={draft} disabled={disabled} groups={groups} revealed={revealed} suggestions={inChat ? suggestions : undefined} onChange={onChange} coach={coach} onSend={send} />}
      {ticket && <AmountLadder question={question} ranges={ticketRanges} disabled={disabled} staging={inChat} exactLabel="정확한 금액 알아요 (기록 있음)" onCommit={commit} onRange={range => stage(`${range.label} (예상)`)} onExact={amount => stage(`${formatWon(amount)} (실제 기록)`)} />}
      {prefill && <div className={styles.chipStep} role="group" aria-label="문장 시작 선택">
        <div className={styles.chipRow}>{options.map(option => <button key={option.value} type="button" className={styles.chip} data-selected={draft.text.trim() === option.label || undefined} disabled={disabled} onClick={() => { onChange({ ...draft, custom: false, selected: [], unknown: false, text: option.label }); onComposer?.("○○"); }}>{option.label}</button>)}</div>
        {!question.hint && <p className={styles.chipHelp}>탭하면 입력창에 채워져요. ○○ 자리는 직접 바꾸고 보내 주세요.</p>}
      </div>}
      {basisOptions.length > 0 && <div className={styles.chipStep} role="group" aria-label="가격 기준">
        <p className={styles.stepLegend}>가격 기준</p>
        <div className={styles.chipRow}>{basisOptions.map(option => <button key={option.value} type="button" className={styles.chip} aria-pressed={draft.selected.includes(option.value)} data-selected={draft.selected.includes(option.value) || undefined} disabled={disabled} onClick={() => onChange({ ...draft, custom: false, unknown: false, selected: [option.value] })}>{option.label}</button>)}</div>
      </div>}
      {numeric && question.id === "price" && snapshot.intake.mode !== "operating" && <CostPriceHelper disabled={disabled} onCommit={(price, unitCost) => { onCarry?.("structure.unitCost", formatWon(unitCost)); commit(price); }} />}
      {numeric && !candidate && (question.unit === "원"
        ? (!basisOptions.length || basis) && <AmountLadder key={basis ?? "ladder"} quick={coach} question={question} ranges={ranges} legend={months && months > 1 ? `${months}개월 합계 기준` : undefined} disabled={disabled} staging={inChat} onCommit={commit} />
        : <NumberQuick question={question} draft={draft} presets={numberPresets(question)} disabled={disabled} staging={inChat} onChange={onChange} onCommit={commit} />)}
      {period && <div className={styles.periodPicker} role="group" aria-label="실적 기간 선택">
        <div className={styles.presetChips}>
          {PERIOD_PRESETS.map(preset => <button key={preset.id} type="button" className={styles.presetChip} aria-pressed={draft.text === periodPresetRange(preset.id)} disabled={disabled} onClick={() => { setCustomPeriod(false); commit(periodPresetRange(preset.id)); }}>{preset.label}</button>)}
          <button type="button" className={styles.presetChip} data-selected={customPeriod || undefined} aria-expanded={customPeriod} aria-controls="intake-period-range" disabled={disabled} onClick={() => setCustomPeriod(value => !value)}>직접 선택</button>
        </div>
        {customPeriod && <div id="intake-period-range" className={styles.dateRange}>
          <FieldLabel><span>시작일</span><TextField type="date" value={periodStart} max={periodEnd || undefined} disabled={disabled} onChange={event => setPeriodStart(event.target.value)} /></FieldLabel>
          <FieldLabel><span>종료일</span><TextField type="date" value={periodEnd} min={periodStart || undefined} disabled={disabled} onChange={event => setPeriodEnd(event.target.value)} /></FieldLabel>
          <AppButton type="button" variant="secondary" className={styles.secondaryButton} disabled={disabled || !customPeriodValid} onClick={() => commit(`${periodStart} / ${periodEnd}`)}>{inChat ? "기간 선택" : "이 기간으로 저장"}<Check size={17} aria-hidden="true" /></AppButton>
        </div>}
      </div>}
      {inChat && <button type="button" className={styles.unknownChoice} aria-pressed={!!draft.unknown} disabled={disabled} onClick={() => (draft.unknown ? onChange : send)({ ...draft, text: "", custom: false, selected: [], unknown: !draft.unknown, ksic: undefined })}><strong>{coach ? "잘 모르겠어요" : "아직 정하지 않았어요"}</strong></button>}
      {inChat && draft.unknown && <details className={styles.undecidedHelp}><summary>{undecided.examples.length ? "예시를 보고 정할래요" : "무엇을 정하는 건가요?"}</summary>
        <p>{undecided.text}</p>
        {undecided.examples.length > 0 && <div className={styles.chipRow} role="group" aria-label={`${question.label} 예시`}>{undecided.examples.map(example => <button key={example} type="button" className={styles.chip} disabled={disabled} onClick={() => onChange({ ...draft, text: example, selected: [], unknown: false, custom: false })}>{example}</button>)}</div>}
      </details>}
      {!choice && !inChat && <div className={styles.answerField}>
        <label className={styles.srOnly} htmlFor={`intake-answer-${question.id}`}>{candidate && draft.custom ? "직접 생각한 사업" : question.label}</label>
        {question.kind === "number" ? <FieldGroup className={styles.numberField}><input id={`intake-answer-${question.id}`} type="text" inputMode="decimal" autoComplete="off" maxLength={80} value={draft.text} onChange={event => onChange({ ...draft, text: event.target.value })} aria-describedby={hintId} /><span>{question.unit}</span></FieldGroup>
          : <TextArea className={styles.answerText} id={`intake-answer-${question.id}`} rows={5} maxLength={1200} value={draft.text} onChange={event => onChange({ ...draft, text: event.target.value })} aria-describedby={hintId} />}
        <p className={styles.fieldHint} id={hintId}>{question.kind === "number" ? `단위: ${question.unit || "숫자"}${question.period ? ` · ${question.period}` : ""}` : `${draft.text.length.toLocaleString("ko-KR")} / 1,200자`}</p>
      </div>}
      <div className={styles.formActions}>
        {!inChat && <AppButton variant="secondary" className={styles.secondaryButton} type="button" disabled={disabled} onClick={() => onAnswer(null, true, question.id)}>아직 정하지 않았어요</AppButton>}
        {!inChat && <AppButton variant="primary" className={styles.primaryButton} type="submit" disabled={disabled || !valid}>{editing ? "답변 수정" : "답변 저장"}<ArrowRight size={18} aria-hidden="true" /></AppButton>}
      </div>
      </div>
    </form>
    {cardFoot}
  </section>;
}

/** hybrid_text_chips (spec §2): step chips write the assembled sentence into `draft.text`; the composer only supplements it. */
function HybridChips({ question, draft, disabled, groups, revealed, suggestions, onChange, coach = false, onSend }: {
  question: IntakeQuestion; draft: AnswerDraft; disabled: boolean; groups: ReturnType<typeof optionGroups>; revealed: (index: number) => boolean;
  /**
   * 이 사업에 맞춘 AI 추천 — 따로 상자에 두면 아래 선택지와 겹쳐 보여 무엇을 골라야 할지 헷갈렸다(소유자 피드백 2026-10-22).
   * 첫 선택지 줄 맨 앞에 ✨ 표시를 단 칩으로 섞어 두고, 같은 한도(최대 N개)로 함께 센다. 고르면 답 문장 조각으로 합쳐진다.
   */
  suggestions?: QuestionSuggestions; onChange: (value: AnswerDraft) => void;
  /** Coach chat: send as soon as every step is filled; a partial pick is sent from the composer, where the picked chips appear as text. */
  coach?: boolean; onSend?: (value: AnswerDraft) => void;
}) {
  const limit = chipLimit(question.id);
  const aiItems = suggestions?.items ?? [];
  const pieces = unmatchedPieces(question, draft.text);
  // 추천이 있으면 업종 칩 표는 접는다 — 둘이 같이 보이면 사업과 상관없는 칩이 섞여 보였다(소유자 피드백 2026-11-04). 이미 고른 칩이 있으면 펼친 채로
  const [showAll, setShowAll] = useState(false);
  const extraPicked = aiItems.filter(item => pieces.includes(item)).length;
  // 추천은 첫 선택지 줄(필터가 아닌 첫 단계)에 붙는다
  const aiGroup = groups.findIndex(group => !isFilterGroup(group.name));
  // 한 개만 고르는 질문은 추천끼리 바꿔 끼운다
  const toggleSuggestion = (item: string) => {
    const nextPieces = pieces.includes(item) ? pieces.filter(piece => piece !== item) : [...(limit > 1 ? pieces : pieces.filter(piece => !aiItems.includes(piece))), item];
    onChange({ ...draft, custom: false, unknown: false, text: assembleHybridText(question, draft.selected, nextPieces) });
  };
  const next = (selected: string[]): AnswerDraft => ({ ...draft, custom: false, unknown: false, selected, text: assembleHybridText(question, selected, pieces) });
  const update = (selected: string[]) => {
    const value = next(selected);
    (coach && onSend && !extraPicked && hybridComplete(question, selected) ? onSend : onChange)(value);
  };
  // 덜 고른 답은 입력창(코치 채팅에서는 고른 칩이 글로 채워진다)의 보내기로 보낸다 — 칩 옆에 '이대로 보내기'를 따로 두면 보낼 곳이 둘이라 헷갈린다(소유자 피드백 2026-10-09)
  const tap = (value: string) => update(toggleChip(question, draft.selected, value));
  const picked = (group: string) => (question.options ?? []).find(option => option.group === group && draft.selected.includes(option.value));
  // Count step: capacity after its unit chip, goal for an "N건" metric. The count lives in draft.selected as "#n".
  const countUnit = question.id === "capacity" ? picked(CHIP_GROUPS.unit)?.label : question.id === "goal" && metricNeedsCount(picked(CHIP_GROUPS.metric)?.label) ? "건" : undefined;
  const count = selectedCount(draft.selected);
  return <div className={styles.chipSteps}>{[...groups.map((group, index) => {
    if (!revealed(index)) return null;
    const filter = isFilterGroup(group.name);
    const stepLimit = filter ? 1 : limit;
    const picked = group.options.filter(option => draft.selected.includes(option.value)).length + (filter ? 0 : extraPicked);
    const title = groupTitle(group.name);
    const withAi = index === aiGroup && !!suggestions;
    // 추천 칩으로 보이는 보기를 골랐을 땐 접힌 채 둔다(같은 보기라 펼칠 이유가 없다)
    const folded = withAi && aiItems.length > 0 && !showAll && !group.options.some(option => draft.selected.includes(option.value) && !aiItems.includes(option.label));
    const note = !suggestions ? "" : suggestions.pending ? "이 사업에 맞춘 추천을 고르고 있어요" : suggestions.source === "ai" ? "이 사업에 맞춘 답을 앞에 두었어요" : "비슷한 사업에서 많이 고르는 답을 앞에 두었어요";
    return <div key={group.name ?? index} className={styles.chipStep} role="group" aria-label={title || question.label} data-step={groups.length > 1 ? index + 1 : undefined}>
      {/* '최대 N개 · 0/N' 세기는 질문 제목에 이미 있는 말을 또 보여 헷갈렸다(소유자 2026-11-04) — 한도는 칩이 비활성화되는 것으로 안다 */}
      {(title || withAi) && <p className={styles.stepLegend}>{title}{withAi && <span className={styles.suggestionNote} role="status">{!suggestions?.pending && <b className={styles.chipTag} aria-hidden="true">추천</b>}{note}</span>}</p>}
      <div className={styles.chipRow}>{withAi && suggestions?.pending && aiItems.length === 0 && [180, 140].map(width => <span key={`ai-wait-${width}`} className={styles.suggestionSkeleton} style={{ width }} aria-hidden="true" />)}{index === aiGroup && aiItems.map(item => {
        // 자체 추천은 보기 표의 글자 그대로라 '표에 없는 추가 글'이 아니다 — 같은 보기가 있으면 그 보기를 고른 것으로(접힌 칩과 한 몸)
        const option = group.options.find(candidate => candidate.label === item);
        const selected = option ? draft.selected.includes(option.value) : pieces.includes(item);
        return <button key={`ai-${item}`} type="button" className={`${styles.chip} ${styles.suggestionChip}`} aria-pressed={selected} data-selected={selected || undefined} data-picked={selected || undefined} disabled={disabled || !selected && stepLimit > 1 && picked >= stepLimit} onClick={() => option ? tap(option.value) : toggleSuggestion(item)}><span className={styles.suggestionLabel}>{item}<span className={styles.srOnly}> (맞춤 추천)</span></span></button>;
      })}{folded ? <button type="button" className={styles.chip} disabled={disabled} aria-expanded={false} onClick={() => setShowAll(true)}>다른 선택지 보기<ChevronRight size={14} aria-hidden="true" /></button> : group.options.filter(option => !(index === aiGroup && aiItems.includes(option.label))).map(option => {
        const selected = draft.selected.includes(option.value);
        /*
         * 고른 칩은 입력창 글로 옮겨 가므로 줄에서 사라진다(data-picked, 코치 채팅 CSS). 필터 단계 칩은 다음 단계의 기준이라 남긴다.
         * 입력창 글에 아직 안 들어간 칩(목표의 기간 — 목표를 고르기 전에는 글이 비어 있다)은 고른 채로 남긴다: 예전엔 눌러도 글이 안 생기면서 칩만 사라져
         * '6개월 안에'가 숨은 채 골라져 있었다(2026-11-16 점검)
         */
        const moved = selected && !filter && chipInComposer(draft.text, option.label);
        return <button key={option.value} type="button" className={styles.chip} aria-pressed={selected} data-selected={selected || undefined} data-picked={moved || undefined} disabled={disabled || !selected && stepLimit > 1 && picked >= stepLimit} onClick={() => tap(option.value)}>{goalChipLabel(question.id, option.label)}{option.hint && <small className={styles.chipHint}>{option.hint}</small>}</button>;
      })}</div>
    </div>;
  }), countUnit !== undefined && <CountStep key="count" question={question} unit={countUnit} count={count} disabled={disabled} onCount={value => update(withCount(draft.selected, value))} />]}</div>;
}

/** 고른 칩의 글이 입력창 답 글에 들어갔는지 — 들어간 칩만 줄에서 뺀다 */
export const chipInComposer = (text: string, label: string) => !!label && text.includes(label);

/**
 * 목표 칩의 'N원'·'N건' 자리표는 칩에서 감춘다 — 금액·건수는 바로 다음 단계에서 고른다('월 매출 N원' → '목표 월 매출').
 * 값(답 문장 조립)은 그대로 'N원'을 쓴다.
 */
const goalChipLabel = (questionId: string, label: string) => questionId !== "goal" ? label : label === "월 매출 N원" ? "목표 월 매출" : label.replace(/\s*N원/, "").replace(/\s*N건/, " 건수");

/** Preset chips + stepper for a count inside a hybrid answer; the composer sends the final answer. */
function CountStep({ question, unit, count, disabled, onCount }: { question: IntakeQuestion; unit: string; count: number | undefined; disabled: boolean; onCount: (value: number | undefined) => void }) {
  const presetQuestion = { id: question.id, unit, period: question.period };
  const presets = numberPresets(presetQuestion);
  const step = stepFor(count ?? 0, unit);
  return <div className={styles.chipStep} role="group" aria-label={`${unit} 수량`}>
    <p className={styles.stepLegend}>{question.id === "goal" ? "목표 건수" : `수량 (${unit})`}</p>
    {presets.length > 0 && <div className={styles.chipRow}>{presets.map(preset => <button key={preset} type="button" className={styles.chip} aria-pressed={count === preset} data-selected={count === preset || undefined} disabled={disabled} onClick={() => onCount(count === preset ? undefined : preset)}>{numberPresetLabel(presetQuestion, preset)}</button>)}</div>}
    <div className={styles.stepper} role="group" aria-label="수량 조정">
      <button type="button" className={styles.stepButton} aria-label={`${step}${unit} 줄이기`} disabled={disabled || (count ?? 0) <= 0} onClick={() => onCount(Math.max(0, (count ?? 0) - stepFor(Math.max(0, (count ?? 0) - 1), unit)))}>−</button>
      <FieldGroup as="label" className={styles.stepValue}><span className={styles.srOnly}>수량</span><input type="text" inputMode="numeric" autoComplete="off" maxLength={9} placeholder="0" value={count === undefined ? "" : String(count)} onChange={event => { const digits = event.target.value.replace(/[^\d]/g, ""); onCount(digits ? Number(digits) : undefined); }} /><span>{unit}</span></FieldGroup>
      <button type="button" className={styles.stepButton} aria-label={`${step}${unit} 늘리기`} disabled={disabled} onClick={() => onCount((count ?? 0) + step)}>+</button>
    </div>
  </div>;
}

/** Presets and the stepper stage the same answer as the chat composer. */
function NumberQuick({ question, draft, presets, disabled, staging, onChange, onCommit }: {
  question: IntakeQuestion; draft: AnswerDraft; presets: number[]; disabled: boolean; staging: boolean; onChange: (value: AnswerDraft) => void; onCommit: (value: IntakeValue) => void;
}) {
  const unit = question.unit ?? "";
  const numericText = draft.text.trim().replace(new RegExp(`\\s*${unit}$`), "");
  const current = numericText && /^\d+(?:\.\d+)?$/.test(numericText) ? Number.parseFloat(numericText) : null;
  const max = question.fieldKey === "hoursPerWeek" ? 168 : Number.POSITIVE_INFINITY;
  const setValue = (next: number) => onChange({ ...draft, unknown: false, text: String(Math.min(max, Math.max(0, next))) });
  const step = stepFor(current ?? 0, unit);
  return <div className={styles.numberQuick}>
    {presets.length > 0 && <div className={styles.chipRow} role="group" aria-label="자주 고르는 값">{presets.map(preset => <button key={preset} type="button" className={styles.chip} data-selected={current === preset || undefined} disabled={disabled} onClick={() => onCommit(numberAnswer(preset, unit))}>{numberPresetLabel(question, preset)}</button>)}</div>}
    <div className={styles.stepper} role="group" aria-label="값 조정">
      <button type="button" className={styles.stepButton} aria-label={`${step}${unit} 줄이기`} disabled={disabled || (current ?? 0) <= 0} onClick={() => setValue((current ?? 0) - stepFor(Math.max(0, (current ?? 0) - 1), unit))}>−</button>
      <FieldGroup as="label" className={styles.stepValue}><span className={styles.srOnly}>{question.label}</span><input type="text" inputMode="decimal" autoComplete="off" maxLength={12} placeholder="0" value={numericText} disabled={disabled} onChange={event => onChange({ ...draft, unknown: false, text: event.target.value.replace(/[^\d.]/g, "") })} /><span>{unit}{question.period ? ` / ${question.period}` : ""}</span></FieldGroup>
      <button type="button" className={styles.stepButton} aria-label={`${step}${unit} 늘리기`} disabled={disabled || (current ?? 0) >= max} onClick={() => setValue((current ?? 0) + step)}>+</button>
      {!staging && <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={disabled || current === null || current > max} onClick={() => current !== null && onCommit(numberAnswer(current, unit))}>이 값으로 저장</AppButton>}
    </div>
  </div>;
}

/** range_chips_with_exact (spec §2): a won ladder, then lower / upper / exact (만원 keypad with a 원 toggle). Only "0원" sends from step 1. */
/** 원가로 판매가 계산 — 1개당 원가와 원가 비율을 고르면 판매가를 제안하고, 누르면 가격 답으로 넣는다. 넣은 원가는 다음 변동비 질문에 미리 채운다. */
function CostPriceHelper({ disabled, onCommit }: { disabled: boolean; onCommit: (price: IntakeValue, unitCost: number) => void }) {
  const [costText, setCostText] = useState("");
  const [ratio, setRatio] = useState<number>(30);
  const cost = /^\d+$/.test(costText.replace(/,/g, "")) ? Number(costText.replace(/,/g, "")) : null;
  const result = cost ? suggestPriceFromCost(cost, ratio) : null;
  return <details className={styles.costHelper}>
    <summary>가격을 모르겠다면 원가로 계산해 보기</summary>
    <p className={styles.chipHelp}>상품 1개(서비스 1건)를 만드는 데 드는 재료·포장·외주비를 넣고, 판매가에서 원가가 차지할 비율을 골라 주세요. 업종마다 다르니 내 원가 구조에 맞는 비율을 고르면 돼요.</p>
    <FieldLabel className={styles.costHelperInput}><span>1개당 원가</span><FieldGroup as="span"><input inputMode="numeric" value={costText} placeholder="예: 1500" disabled={disabled} onChange={event => setCostText(event.target.value.replace(/[^\d,]/g, ""))} /><em>원</em></FieldGroup></FieldLabel>
    <div className={styles.chipRow} role="group" aria-label="원가 비율">{COST_RATIO_PRESETS.map(value => <button key={value} type="button" className={styles.chip} aria-pressed={ratio === value} data-selected={ratio === value || undefined} disabled={disabled} onClick={() => setRatio(value)}>원가 {value}%</button>)}</div>
    {result && <div className={styles.costHelperResult}>
      <p>제안 판매가 <strong>{formatWon(result.price)}</strong> · 1개 팔 때마다 원가를 빼고 {formatWon(result.margin)}이 남아요 (원가 {ratio}% 기준).</p>
      <AppButton type="button" variant="secondary" className={styles.secondaryButton} disabled={disabled} onClick={() => cost && onCommit(formatWon(result.price), cost)}>이 가격으로 입력<Check size={17} aria-hidden="true" /></AppButton>
    </div>}
  </details>;
}

function AmountLadder({ question, ranges, legend, disabled, staging, exactLabel = "정확히 입력", onCommit, onRange, onExact, quick = false }: {
  question: IntakeQuestion; ranges: AmountRange[]; legend?: string; disabled: boolean; staging: boolean; exactLabel?: string;
  /** Coach chat: one tap on a range saves its middle value (owner decision 2026-10-07); exact amounts go through the composer. */
  quick?: boolean;
  /** Number mode sends wonAnswer() through onCommit; text mode (onRange + onExact) writes into the draft instead. */
  onCommit: (value: IntakeValue) => void; onRange?: (range: AmountRange) => void; onExact?: (amount: number) => void;
}) {
  const [rangeIndex, setRangeIndex] = useState<number | null>(null);
  const [keypad, setKeypad] = useState(ranges.length === 0);
  const [unitScale, setUnitScale] = useState<10000 | 1>(10000);
  const [amountText, setAmountText] = useState("");
  const range = rangeIndex === null ? null : ranges[rangeIndex];
  const openKeypad = (start: number | null) => {
    if (start !== null && start > 0) { const scale = start % 10000 === 0 ? 10000 : 1; setUnitScale(scale); setAmountText(String(start / scale)); } else setAmountText("");
    setKeypad(true);
    /* 범위 하한을 미리 넣어 두면 그 뒤에 이어 쳐서 30006000 처럼 되기 쉬웠다 — 열자마자 전체 선택해 바로 덮어쓰게 */
    window.requestAnimationFrame(() => { const input = document.getElementById(`intake-exact-${question.id}`) as HTMLInputElement | null; input?.focus(); input?.select(); });
  };
  const pick = (index: number) => {
    const item = ranges[index];
    if (onRange) { onRange(item); return; } // text mode: the range label itself becomes the answer text
    if (item.min === 0 && item.max === 0 || item.max === 0) return onCommit("0원");
    // 범위 이름을 그대로 보낸다 — 계산은 서버가 범위 가운데 값으로 하고, 대화에는 고른 범위('100만원 미만')가 보인다(정한 금액처럼 보이지 않게)
    if (quick) return onCommit(item.label);
    setRangeIndex(index); setKeypad(false);
  };
  const parsed = /^\d+(?:\.\d+)?$/.test(amountText.replace(/,/g, "")) ? Number.parseFloat(amountText.replace(/,/g, "")) : null;
  const amount = parsed === null ? null : Math.round(parsed * unitScale);
  const logChips = range ? openEndPresets(range) : [];
  return <div className={styles.amountLadder} data-stage={keypad ? "exact" : range ? "bounds" : "ranges"}>
    {legend && !range && !keypad && <p className={styles.stepLegend}>{legend}</p>}
    {!range && ranges.length > 0 && <div className={styles.chipRow} role="group" aria-label="금액 범위">{ranges.map((item, index) => <button key={item.label} type="button" className={styles.chip} disabled={disabled} onClick={() => pick(index)}>{item.label}</button>)}</div>}
    {!range && !keypad && onRange && <div className={styles.chipRow}><button type="button" className={styles.chip} disabled={disabled} onClick={() => openKeypad(null)}>{exactLabel}</button></div>}
    {range && <div className={styles.chipStep} role="group" aria-label={`${range.label} 안에서 고르기`}>
      <p className={styles.stepLegend}>{range.label}<AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={() => { setRangeIndex(null); setKeypad(false); }}>범위 다시 고르기</AppButton></p>
      <div className={styles.chipRow}>
        {range.min !== null && range.min > 0 && <button type="button" className={styles.chip} disabled={disabled} onClick={() => onCommit(wonAnswer(range.min!))}>적게 잡아 {wonLabel(range.min)}</button>}
        {range.max !== null && <button type="button" className={styles.chip} disabled={disabled} onClick={() => onCommit(wonAnswer(range.max!))}>많게 잡아 {wonLabel(range.max)}</button>}
        {logChips.slice(1).map(value => <button key={value} type="button" className={styles.chip} disabled={disabled} onClick={() => onCommit(wonAnswer(value))}>{wonLabel(value)}</button>)}
        {!keypad && <button type="button" className={styles.chip} disabled={disabled} onClick={() => openKeypad(range.min)}>{exactLabel}</button>}
      </div>
    </div>}
    {keypad && <div className={styles.keypad} role="group" aria-label="정확한 금액 입력">
      <div className={styles.keypadRow}>
        <TextField id={`intake-exact-${question.id}`} type="text" inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0" disabled={disabled} aria-label={`정확한 금액 (${unitScale === 10000 ? "만원" : "원"} 단위)`} value={amountText} onChange={event => setAmountText(event.target.value.replace(/[^\d.,]/g, ""))} />
        <div className={styles.unitToggle} role="group" aria-label="입력 단위">
          <button type="button" aria-pressed={unitScale === 10000} disabled={disabled} onClick={() => { if (unitScale !== 10000) { setUnitScale(10000); setAmountText(amount !== null && amount % 10000 === 0 ? String(amount / 10000) : ""); } }}>만원</button>
          <button type="button" aria-pressed={unitScale === 1} disabled={disabled} onClick={() => { if (unitScale !== 1) { setUnitScale(1); setAmountText(amount !== null ? String(amount) : ""); } }}>원 단위</button>
        </div>
      </div>
      <p className={styles.keypadPreview}>{amount !== null ? `= ${formatWon(amount)}${question.period ? ` / ${question.period}` : ""}` : "숫자만 입력해 주세요"}</p>
      <AppButton type="button" variant="secondary" className={styles.secondaryButton} disabled={disabled || amount === null} onClick={() => { if (amount === null) return; if (onExact) { onExact(amount); setKeypad(false); } else onCommit(wonAnswer(amount)); }}>{staging ? "금액 선택" : onExact ? "이 금액으로 적기" : "이 금액으로 저장"}<Check size={17} aria-hidden="true" /></AppButton>
    </div>}
  </div>;
}


/**
 * "채팅으로 수정하기" turn: a short intro with examples, the AI's tidy-up while it runs, then the proposed changes
 * to confirm or cancel. Requests outside this business never reach the AI (server-side filter).
 */
/**
 * 계획서 전(사업 방향만 정한 상태) 채팅 수정의 확인 카드 — 적은 말로 바뀔 값을 먼저 보여 주고 '바꾸기 · 그대로 두기'를 묻는다.
 * 예전엔 묻지 않고 바로 바꾼 뒤 사업 방향을 통째로 다시 정리해, 실수로 적은 한 줄에도 정해 둔 방향이 바뀌었다(대표 지적 2026-11-26).
 * 칸으로 옮길 값은 없지만 방향을 다시 정리할 말이면(job.rethink) 값 목록 없이 묻는다.
 */
export function DirectionEditConfirm({ snapshot, disabled, onApply, onDismiss }: { snapshot: IntakeSnapshot; disabled: boolean; onApply: () => void; onDismiss: () => void }) {
  const job = snapshot.intake.job?.kind === "edit" ? snapshot.intake.job : null;
  if (!job || job.status !== "complete" || job.proposalStatus || !(job.proposal?.length || job.rethink)) return null;
  const changes = job.proposal ?? [];
  return <div className={styles.changeCard} data-edit-proposal data-before-plan>
    <b>{changes.length ? "이렇게 바꿀게요" : "사업 방향을 다시 정리할까요?"}</b>
    {changes.map(change => {
      const question = snapshot.questions.find(item => item.id === change.questionId);
      const current = snapshot.intake.answers[change.questionId];
      const before = question && current?.status === "answered" ? summaryAnswerText(question, current.value, snapshot.candidateIdeas) : "";
      const after = question ? summaryAnswerText(question, change.value, snapshot.candidateIdeas) : String(change.value);
      return <p key={change.questionId}><span>{question?.label ?? change.questionId}</span>{before && <s>{before}</s>}<strong>{after}</strong></p>;
    })}
    <small>{changes.length ? "바꾸면 이 기준으로 사업 방향을 다시 정리해요." : "말씀하신 내용을 넣어 사업 방향을 다시 정리해요."}</small>
    <div className={styles.chipRow}><button type="button" className={`${styles.chip} ${styles.chipStrong}`} disabled={disabled} onClick={onApply}>{changes.length ? "바꾸기" : "다시 정리하기"}</button><button type="button" className={styles.chip} disabled={disabled} onClick={onDismiss}>그대로 두기</button></div>
  </div>;
}

export function EditChatTurn({ snapshot, disabled, onSend, onApply, onDismiss, pro = false, chapters , intro = true }: { snapshot: IntakeSnapshot; disabled: boolean; onSend: (text: string) => void; onApply: () => void; onDismiss: () => void;
  /** 작업실 PC: 카드 위 작업 기록('바꿀 곳 N군데를 찾았어요') · 머리의 군데 수 · 지금 → 바꿀 글 화살표. 예시 칩은 입력창 위 추천 줄이 맡는다 */
  pro?: boolean;
  /** 작업실 PC: 계획서 칸이 이 제안의 바뀔 글을 찾은 장('1장 사업 개요') — 바뀌는 곳 아래 작은 회색 칩. 계획서 칸을 안 열었으면 없다 */
  chapters?: string[];
  /** 첫 안내 한 줄을 보일지 — 작업실은 늘 열린 입력칸이 같은 말을 해서 뺀다 */
  intro?: boolean }) {
  const job = snapshot.intake.job?.kind === "edit" ? snapshot.intake.job : null;
  const running = !!job && ["queued", "running"].includes(job.status);
  const pending = !!job && job.status === "complete" && !!job.proposal?.length && !job.proposalStatus;
  const price = snapshot.intake.answers.price;
  const examples = editExamples(price?.status === "answered" ? price.value : null);
  return <section className={styles.editTurn} aria-label="계획서 수정" data-edit-chat>
    {/* 장의 문장을 다시 쓰는 게 아니라 사업 내용(답변)을 바꾼다 — 약속과 하는 일이 같게(여정 점검 2026-10-23) */}
    {!job && intro && <div className={styles.assistantMessage}><p>바꾸고 싶은 사업 내용(가격·고객·상품·목표 등)을 말씀해 주세요.</p></div>}
    {running && <JobProgress snapshot={snapshot} announce variant="chat" />}
    {pending && pro && <WorkLog items={[editFoundItem(job!.proposal!.length)]} />}
    {pending && <div className={styles.changeCard} data-edit-proposal>
      <b>{pro && <PencilLine size={14} className={styles.changeIcon} aria-hidden="true" />}이렇게 바꿀게요</b>{/* 군데 수는 바로 위 작업 기록(바꿀 곳 N군데를 찾았어요)이 말한다 — 머리에서 또 말하지 않는다(PC 점검 2026-10-24) */}
      {job!.proposal!.map(change => {
        const question = snapshot.questions.find(item => item.id === change.questionId);
        const current = snapshot.intake.answers[change.questionId];
        const before = question && current?.status === "answered" ? summaryAnswerText(question, current.value, snapshot.candidateIdeas) : "";
        const after = question ? summaryAnswerText(question, change.value, snapshot.candidateIdeas) : String(change.value);
        return <p key={change.questionId}><span>{question?.label ?? change.questionId}</span>{before && <s>{before}</s>}{pro && before && <ArrowRight size={13} className={styles.changeArrow} aria-hidden="true" />}<strong>{after}</strong></p>;
      })}
      {pro && !!chapters?.length && <ul className={styles.changeChapters} aria-label="계획서에서 바뀌는 장">{chapters.map(chapter => <li key={chapter}>{chapter}</li>)}</ul>}
      <div className={styles.chipRow}><button type="button" className={`${styles.chip} ${styles.chipStrong}`} disabled={disabled} onClick={onApply}>바꾸기</button><button type="button" className={styles.chip} disabled={disabled} onClick={onDismiss}>그대로 두기</button></div>
    </div>}
    {!running && !pending && !pro && <div className={styles.chipRow}>{examples.map(text => <button key={text} type="button" className={styles.chip} disabled={disabled} onClick={() => onSend(text)}>{text}</button>)}</div>}
  </section>;
}

/**
 * After the plan document exists the chat is a record of the questions. 작업실에서는 입력창이 늘 열려 있어(onChatEdit)
 * 바꿀 내용·궁금한 점을 바로 적으면 되고, 예전 화면에서는 대화로 고치기 화면으로 보낸다.
 * 고치는 길의 이름은 '대화로 고치기' · '직접 고치기' 두 가지로만 부른다(계획서 칸과 같다).
 */
export function DocumentLockedTurn({ planId, chatEdit, onChatEdit, pro = false, partial, remaining, onPlan }: { planId: string; chatEdit: boolean; onChatEdit?: () => void;
  /** 아직 안 쓴 항목이 남았다 — preview: 결제 전 첫 항목만 씀, missing: 작성 중 건너뜀. '완성됐어요'라고 하지 않고 남은 수를 말한다(바로 아래 '전체 받기 →'·'이어서 작성하기' 단추가 붙는다) */
  partial?: "preview" | "missing"; remaining?: number;
  /** 작업실에서 방금 끝난 차례: '계획서 보기'를 링크 대신 칸 전환으로 */
  onPlan?: () => void;
  /** 작업실 PC: 안내 아래 복사 줄만 두고 단추 줄은 뺀다 — 계획서 보기는 칸 탭, 대화로 고치기는 늘 열린 입력창, 직접 고치기는 계획서 칸에 있다 */
  pro?: boolean }) {
  const id = encodeURIComponent(planId);
  /* 여기가 마지막 단계다 — 끝났다는 느낌이 들게 축하 말을 앞에 두고 단추는 오른쪽 끝에(대표 요청 2026-11-13). 무엇을 할지는 따로 말하지 않는다(r37 글 점검) */
  const left = remaining ? `남은 ${remaining}개 항목` : "남은 항목";
  const text = partial === "preview" ? `첫 항목을 먼저 써 봤어요. 읽어 보시고 괜찮으면 ${left}도 이어서 써 드려요.` : partial === "missing" ? `${left}을 아직 쓰지 못했어요. 아래에서 이어서 쓸 수 있어요.` : "축하합니다! 사업계획서가 완성됐어요.";
  const message = partial ? <p>{text}</p> : <p><strong>축하합니다!</strong> 사업계획서가 완성됐어요.</p>;
  if (partial) return <section className={styles.lockedTurn} aria-label={partial === "preview" ? "첫 항목 작성 완료" : "사업계획서 일부 작성"} data-document-locked data-partial={partial}>
    <div className={styles.assistantMessage}>{message}</div>
    <MessageMeta text={text} />
    <div className={styles.chipRow}>
      {onPlan ? <button type="button" className={`${styles.chip} ${styles.chipStrong}`} onClick={onPlan}>{partial === "preview" ? "첫 항목 보기" : "계획서 보기"}</button>
        : <Link className={`${styles.chip} ${styles.chipStrong}`} href={`/plan/document?planId=${id}`}>{partial === "preview" ? "첫 항목 보기" : "계획서 보기"}<ChevronRight size={16} aria-hidden="true" /></Link>}
    </div>
  </section>;
  if (pro) return <section className={styles.lockedTurn} aria-label="사업계획서 완성" data-document-locked>
    <div className={styles.assistantMessage}>{message}</div>
    <MessageMeta text={text} />
    {/* 다 쓴 사업을 다시 열어도 다음 단추가 하나 있다 — 예전엔 축하 말만 있고 누를 것이 없었다(2026-11-29) */}
    {onPlan && <div className={styles.chipRow}><button type="button" className={`${styles.chip} ${styles.chipStrong}`} onClick={onPlan}>계획서 보기</button></div>}
  </section>;
  return <section className={styles.lockedTurn} aria-label="사업계획서 완성" data-document-locked>
    <div className={styles.assistantMessage}>{message}</div>
    {/* 다른 화면으로 가는 칩은 끝에 ›(휴대폰 점검 2026-10-24) */}
    {/* 다 만든 뒤 할 일은 '계획서 보기'가 먼저다 — 예전엔 세 단추가 같은 무게라 무엇을 누를지 몰랐다(여정 점검 2026-10-22) */}
    <div className={styles.chipRow}>
      <Link className={`${styles.chip} ${styles.chipStrong}`} href={`/plan/document?planId=${id}`}>계획서 보기<ChevronRight size={16} aria-hidden="true" /></Link>
      {/* 작업실(onChatEdit)은 '계획서 보기' 하나 — 고치기는 바로 아래 늘 열린 입력창, 손으로 고치기는 계획서 페이지 메뉴(2026-11-10). 예전 화면만 두 길을 칩으로 */}
      {!onChatEdit && chatEdit && <Link className={styles.chip} href={`/plan/chat?planId=${id}&edit=chat`}>대화로 고치기<ChevronRight size={16} aria-hidden="true" /></Link>}
      {!onChatEdit && <Link className={styles.chip} href={`/plan/document?planId=${id}&edit=facts`}>직접 고치기<ChevronRight size={16} aria-hidden="true" /></Link>}
    </div>
  </section>;
}

/*
 * 작업실 대화 칸: 이번에 사업계획서 작성이 끝나면 진행 카드 자리에 남기는 마무리 말 — 다음에 할 일 두 가지를 바로 고르게 한다.
 * '계획서 보기'는 오른쪽(휴대폰은 계획서 탭)을 보여 주고, '홈페이지 만들기'는 홈페이지 탭으로 간다.
 */
const FINISHED_TEXT = "축하합니다! 사업계획서가 완성됐어요.";
export function GenerationFinishedTurn({ onPlan, onHomepage, pro = false }: { onPlan: () => void; onHomepage: () => void; pro?: boolean }) {
  return <section className={styles.lockedTurn} aria-label="사업계획서 작성 완료" data-generation-finished>
    <div className={styles.assistantMessage}><p>{FINISHED_TEXT}</p></div>
    <MessageMeta text={FINISHED_TEXT} />
    <div className={styles.chipRow}>
      <button type="button" className={`${styles.chip} ${styles.chipStrong}`} onClick={onPlan}>계획서 보기</button>
      <button type="button" className={styles.chip} onClick={onHomepage}>홈페이지 만들기</button>
    </div>
  </section>;
}

export function ChatSpeaker({ status }: { status?: string }) {
  return <span className={styles.chatSpeaker}><img src="/support-agent-avatar-2026.png" alt="" width="28" height="28" /><span>오늘창업</span>{status && <span className={styles.speakerStatus}>{status}</span>}</span>;
}

/** Messenger-style "typing" bubble; the dots only change brightness, so the layout never jumps. */
function TypingBubble() {
  return <span className={styles.typingBubble} aria-hidden="true"><i /><i /><i /></span>;
}

/** 화면 낭독기 안내('다음 질문을 준비하고 있어요')는 BusinessIntake의 늘 붙어 있는 알림 칸이 맡는다 — 내용과 같이 생기는 칸은 읽히지 않을 때가 있다. */
export function ReplyTyping() {
  return <div className={styles.replyTyping} data-reply-typing><ChatSpeaker /><TypingBubble /></div>;
}

/**
 * fold: 긴 글을 앞부분만 보이고 '전체 내용 보기'로 접는다. 대화의 AI 답은 접지 않는다(fold={false}) — Claude · GPT 처럼 답은 다 보인다
 * (2026-12-01 사장님: 결과 뒤 "이게 최선이야?"의 답이 '전체 내용 보기'로 접혀 나왔다. 결과 카드는 #504 에서 이미 다 펼쳤다).
 */
export function ConversationText({ text, fold = true }: { text: string; fold?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  // 세금·영업신고 답의 출처 줄은 접히는 글에서 떼어 늘 보이는 '출처' 칸으로(2026-11-28 — 접힌 글 뒤에 숨고 긴 주소가 그대로 보였다)
  const { body, footer } = splitFactsFooter(text);
  const preview = fold ? chatTextPreview(body) : null;
  if (!preview && !footer) return <p>{text}</p>;
  return <div className={styles.conversationText}>
    <p>{expanded || !preview ? body : preview}</p>
    {preview && <AppButton type="button" variant="text" className={styles.textButton} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? "접기" : "전체 내용 보기"}</AppButton>}
    {footer && <FactSources footer={footer} />}
  </div>;
}

/** 답 아래 '출처' — 문서 이름을 누르면 공식 누리집이 새 창으로 열린다(https 만, footer.ts 가 거른다) */
function FactSources({ footer }: { footer: FactsFooter }) {
  return <div className={styles.factSources} data-fact-sources>
    {!!footer.cautions?.length && <div className={styles.factCautions} data-fact-cautions>
      <p className={styles.factSourcesLabel}>꼭 확인</p>
      <ul>{footer.cautions.map(caution => <li key={caution}>{caution}</li>)}</ul>
    </div>}
    <p className={styles.factSourcesLabel}>출처</p>
    <ul>
      {footer.sources.map(source => <li key={source.url}>
        <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a>
        <span>{source.checkedAt.replace(/-/g, ".")} 확인{source.stale ? " · 다시 확인 필요" : ""}</span>
      </li>)}
    </ul>
    <p className={styles.factNote}>{footer.note}</p>
  </div>;
}

/** 금액 범위로 답한 질문이면 계산에 쓴 값(서버가 범위 가운데로 넣은 숫자), 아니면 null */
export function rangeAnswerAmount(question: Pick<IntakeQuestion, "kind" | "unit">, answer: IntakeSnapshot["intake"]["answers"][string] | undefined): number | null {
  if (question.kind !== "number" || question.unit !== "원" || answer?.status !== "answered") return null;
  // 대화 화면의 답은 사업 정보 칸 값('250000원')으로 올 때가 많다 — 같은 규칙으로 읽는다
  const amount = typeof answer.value === "number" ? answer.value : typeof answer.value === "string" ? parseWonAmount(answer.value) : undefined;
  return amount !== undefined && /[~～〜–]|미만$|이상$/.test((answer.quote ?? "").replace(/\s+/g, "")) ? amount : null;
}

/** businessDesignReply()가 만든 사업 방향 요약 글인지 — 이 두 소제목이 함께 있는 글은 설계 결과뿐이다. */
/** 답 말풍선 표기 — +/− 단추·연필로 넣은 숫자만 있는 답('25', '6000')도 요약 패널처럼 단위를 붙인다('25시간', '6,000원'). */
function bubbleAnswerText(question: IntakeQuestion | undefined, text: string) {
  if (question?.id === "period") return periodDisplay(text);
  if (/^\d{4,}원$/.test(text)) return formatWon(Number(text.slice(0, -1)));
  if (question?.kind !== "number" || !question.unit || !/^\d[\d,]*(\.\d+)?$/.test(text)) return text;
  // 원은 서버와 같은 규칙으로 읽는다 — '4.500'은 4,500원(4.5를 반올림한 '5원'이 아니다)
  const number = question.unit === "원" ? parseWonAmount(text) ?? NaN : Number(text.replace(/,/g, ""));
  if (!Number.isFinite(number)) return text;
  return question.unit === "원" ? formatWon(number) : `${number.toLocaleString("ko-KR")}${question.unit}`;
}

export const isDesignReplyText = (text: string) => text.includes("\n\n이렇게 제안한 이유\n") && text.includes("\n\n먼저 해볼 일 하나 · 선택 사항\n");

export function ConversationHistory({ snapshot, onEdit, receipt, readOnly = false, pro = false, items = [] }: { snapshot: IntakeSnapshot; onEdit: (id: string) => void; receipt?: string; readOnly?: boolean;
  /** 작업실 PC: AI 답 아래 시각 · 복사 줄, 판매 가격과 비용을 다 답하면 '남는 돈을 계산했어요' 기록 */
  pro?: boolean;
  /**
   * 화면 전용 말 — 저장된 대화와 한 목록(timeline.ts)으로 섞어 그린다. 따로 고정 자리에 그리면 나중에 저장된 답이 그 위로 끼어든다(2026-11-30 '메이플').
   * after 에는 메시지 번호 말고 두 이름표를 쓸 수 있다:
   *  - FIRST_USER: 손님 첫 말 바로 뒤 — 첫 말에 흘러나오는 AI 한마디(LiveComment)
   *  - FIRST_REPLY: 첫 AI 답 자리 — '이렇게 알아들었어요' 줄. 손님이 문장으로 시작했으면 '나머지는 먼저 채웠어요' 답 대신 그 자리에 놓인다(2026-11-29)
   * kind "end" 는 대화 기록 밖 맨 끝(지금 질문 카드 · 생각 중 줄 · 상태 줄).
   */
  items?: Array<TimelineEntry<ReactNode>> }) {
  const lastUserId = [...snapshot.coach.messages].reverse().find(message => message.role === "user")?.id;
  /*
   * 첫 말이 사업 설명이면(홈 입력칸 · '생각한 사업이 있어요') 손님이 한 적 없는 인사 · '지금 어느 단계세요?' · 단계 말풍선 · '어떤 사업인가요?'를 앞에 깔지 않는다 —
   * Claude·GPT처럼 손님이 쓴 첫 말부터 시작한다(2026-11-29 사장님: 쓸데없는 것이 많다). 아이디어 찾기 · 운영 중은 단계 고르기가 실제로 있었으니 그대로.
   */
  const firstUser = snapshot.coach.messages.find(message => message.role === "user");
  const typedStart = snapshot.intake.mode === "startup" && !!firstUser && firstUser.id === snapshot.intake.answers.business?.messageId;
  const firstReplyId = snapshot.coach.messages.find(message => message.role === "assistant" && !isDesignReplyText(message.text))?.id;
  const mode = { exploring: "아이디어를 찾고 있어요", startup: "생각한 사업이 있어요", operating: "사업을 운영 중이에요" }[snapshot.intake.mode];
  /*
   * 업종을 바꾸면(업종 확인의 [바꾸기]·연필로 다시 고르기) 마지막 업종 답만 보인다 — 예전엔 바꾸기 전 업종과 새 업종이
   * 같은 질문과 함께 두 번 쌓여 어느 쪽이 지금 업종인지 헷갈렸다(점검 2026-10-22). 바뀐 답 아래에 '업종을 바꿨어요'를 남긴다.
   */
  const industryLabel = `${getIntakeQuestion(snapshot.intake.mode, snapshot.intake.sector, "industry")?.label ?? "업종"}: `;
  const industryAnswerId = snapshot.intake.answers.industry?.messageId;
  const replacedIndustry = new Set(industryAnswerId && snapshot.coach.messages.some(message => message.id === industryAnswerId)
    ? snapshot.coach.messages.filter(message => message.role === "user" && message.id !== industryAnswerId && message.text.startsWith(industryLabel) && !snapshot.intake.notes.some(note => note.id.startsWith(`${message.id}:`))).map(message => message.id) : []);
  /*
   * 다른 답도 연필로 고치면 새 답이 대화 끝에 쌓인다 — 같은 질문의 예전 답 말풍선은 업종처럼 숨기고 새 답 아래에 '답을 바꿨어요'를 남긴다
   * (점검 r42: 예전 답 '근처 직장인'과 새 답이 같은 질문으로 두 번 보여 어느 쪽이 지금 답인지 헷갈렸다).
   */
  const replacedAnswers = new Map<string, string>();
  for (const question of snapshot.questions) {
    const currentId = snapshot.intake.answers[question.id]?.messageId;
    const currentIndex = currentId ? snapshot.coach.messages.findIndex(message => message.id === currentId) : -1;
    if (question.id === "industry" || currentIndex < 0) continue;
    for (const message of snapshot.coach.messages.slice(0, currentIndex)) {
      if (message.role === "user" && message.text.startsWith(`${question.label}: `) && !snapshot.intake.notes.some(note => note.id.startsWith(`${message.id}:`))) replacedAnswers.set(message.id, currentId!);
    }
  }
  const changedAnswerIds = new Set(replacedAnswers.values());
  // 대화로 고치기의 [바꾸기]가 적용한 답 — 메시지 번호가 '편집 요청 번호:순번'이고 같은 요청의 '바꿨어요' 답이 있다
  const appliedEdit = (id: string) => /:\d+$/.test(id) && snapshot.coach.messages.some(other => other.role === "assistant" && other.id === `${id.replace(/:\d+$/, "")}:reply` && other.text.startsWith("바꿨어요"));
  const margin = pro ? marginLogItem(snapshot) : null;
  /* '알아들은 줄'(FIRST_REPLY) 자리 — 문장으로 시작했으면 '나머지는 먼저 채웠어요' 답이 있던 자리, 아니면 첫 AI 답(보이는 것) 뒤 */
  let firstReplyAnchor: string | null = null;
  const turns = snapshot.coach.messages.map(message => {
      const turn = (() => {
      if (snapshot.intake.job?.kind === "design" && message.id === `${snapshot.intake.job.id}:reply` && snapshot.coach.design?.sourceRevision === (snapshot.coach.documentRevision ?? snapshot.coach.revision)) return null;
      // 사업 방향 요약 글(businessDesignReply)은 대화에 쌓지 않는다 — 앞 답을 고칠 때마다 한 벌씩 늘었다. 최신 방향은 아래 카드 한 곳에만 보인다.
      if (message.role === "assistant" && isDesignReplyText(message.text)) return null;
      // 대화 방식 바꿈('일반 모드로 바꿨어요…') — 예전에 저장된 것도 숨긴다. 화면 상태는 대화 기록에 쌓지 않는다(2026-11-30)
      if (message.role === "assistant" && message.id.endsWith(":depth")) return null;
      if (replacedIndustry.has(message.id) || replacedAnswers.has(message.id)) return null;
      /*
       * 손님이 문장으로 시작했으면 첫 답은 '이렇게 알아들었어요'(afterFirstReply) 한 줄 — '나머지는 먼저 채웠어요'는 대화에 깔지 않는다.
       * 예전엔 첫 질문보다 '나머지는 … 계획서를 만들기 전에 한 번 보여 드려요'가 먼저 나와 순서가 어색했다(손님 여정 2026-11-30 장면 06).
       * 채운 값은 약속대로 계획서 만들기 바로 위 '제가 정한 값'에서 보인다. 그 자리에 알아들은 줄을 둔다(없으면 아무것도 두지 않는다).
       */
      if (typedStart && message.role === "assistant" && isFillNotice(message.text)) {
        firstReplyAnchor ??= message.id;
        return null;
      }
      /*
       * 답과 함께 적은 말(서버가 '<답 번호>:context' 메모로 같이 저장한다)은 말풍선을 따로 만들지 않는다(2026-11-15 사장님) —
       * "돈은 별로 없어 한 삼백"이라고 적으면 '300만원'과 적은 말이 두 개로 올라갔다. 적은 말 하나만 보이고, 읽은 값은 그 아래 작은 글로 남긴다.
       */
      if (message.role === "user" && message.id.endsWith(":context") && snapshot.coach.messages.some(other => other.role === "user" && `${other.id}:context` === message.id)) return null;
      const typed = message.role === "user" ? snapshot.coach.messages.find(other => other.role === "user" && other.id === `${message.id}:context`)?.text : undefined;
      const answerEntry = Object.entries(snapshot.intake.answers).find(([, answer]) => answer.messageId === message.id);
      const notes = snapshot.intake.notes.filter(note => note.id.startsWith(`${message.id}:`) && /^\d+$/.test(note.id.slice(message.id.length + 1)));
      // Older message labels are display-only; edits always use the current stable question ID.
      const question = message.role === "user" && !notes.length ? snapshot.questions.find(question => answerEntry ? question.id === answerEntry[0] : message.text.startsWith(`${question.label}: `)) : undefined;
      // 목록에 없는 질문의 답(탐색 중 '직접 적을래요'로 쓴 사업 소개 등)도 저장할 때 붙인 '사업 소개: ' 머리말은 떼고 보인다 — 손님이 쓴 적 없는 말이다
      const labelled = question ?? (message.role === "user" && !notes.length && answerEntry ? getIntakeQuestion(snapshot.intake.mode, snapshot.intake.sector, answerEntry[0], snapshot.structure?.values) : undefined);
      const text = answerEntry?.[1].status === "unknown" ? "아직 정하지 않았어요" : labelled && message.text.startsWith(`${labelled.label}: `) ? message.text.slice(labelled.label.length + 2) : message.text;
      /*
       * 대화로 고치기에서 [바꾸기]로 적용한 사실(편집 요청 번호:순번)은 손님이 쓴 말이 아니다 — 질문과 내 말풍선으로 다시 쌓지 않고
       * '바꾼 내용' 한 줄로 남긴다(여정 점검 2026-10-23: 적용하면 '주로 누가 이용하나요?'와 새 답 말풍선이 생겼다).
       */
      if (message.role === "user" && appliedEdit(message.id)) return <div key={message.id} className={`${styles.chatTurn} ${styles.changeTurn}`} data-change-turn>
        {/* 바꾼 값은 '이름 | 값' 한 줄씩 — 이어진 줄은 CSS 가 한 카드로 묶고 첫 줄 위에 '바꾼 값' 머리를 단다(예전엔 알약이 서로 붙고 아래 글과 겹쳤다, 2026-11-29) */}
        <p className={styles.changeNote} data-change-note>{labelled ? <><span>{labelled.label}</span><b>{bubbleAnswerText(labelled, text)}</b></> : <b>{text}</b>}</p>
      </div>;
      /* '이 장 고치기'로 보낸 말 — 저장된 머리표 '[1장 사업 개요]'는 말풍선 위 작은 꼬리표로, 말풍선에는 본문만(PC 점검 2026-10-24) */
      const sectionEdit = message.role === "user" && !labelled ? splitSectionEditMessage(text) : null;
      return <div key={message.id} className={styles.chatTurn}>
        {question && !(typedStart && message.id === firstUser?.id) && <div className={styles.assistantMessage}><ChatSpeaker /><p>{questionPromptText(question.prompt)}</p></div>}
        {sectionEdit?.tag && <p className={styles.bubbleTag}><StatusBadge tone="neutral">{sectionEdit.tag}</StatusBadge></p>}
        {/* 내 말풍선 — 누르면(휴대폰) 또는 마우스를 올리면(PC) 아래에 작은 아이콘 줄(복사 · 고치기)이 나타난다(lovable 6단계). 평소엔 숨긴다 */}
        <article className={message.role === "user" ? styles.userMessage : styles.assistantMessage} data-coach-message={message.role} tabIndex={message.role === "user" ? 0 : undefined}>
          {message.role === "assistant" && shapedNoticeBusiness(text) ? <><ChatSpeaker /><ShapedNotice business={shapedNoticeBusiness(text)!} onEdit={!readOnly && snapshot.questions.some(item => item.id === "business") ? () => onEdit("business") : undefined} /></>
            : message.role === "assistant" ? <><ChatSpeaker /><ConversationText fold={false} text={questionPromptText(fillNoticeText(text).replace(/(?:아래 )?"계획서(?: 다시 작성하기|에 반영하기)"를 누르면 바뀐 내용으로 다시 써요\.?/, "바뀐 내용은 계획서를 다시 쓸 때 들어가요.").replace(/(?:아래 )?"계획서 (?:다시 작성하기|에 반영하기)"/, "\"계획서에 반영하기\""))} /></> : attachmentName(text) ? <p data-attachment><Paperclip size={14} aria-hidden="true" /> {attachmentName(text)}</p> : <p>{sectionEdit ? sectionEdit.body : typed ?? bubbleAnswerText(labelled, text)}</p>}
        </article>
        {message.role === "user" && <div className={styles.userActions} data-user-actions>
          <CopyButton text={sectionEdit ? sectionEdit.body : bubbleAnswerText(labelled, text)} />
          {answerEntry && question && !readOnly && <button type="button" className={styles.messageEdit} title="이 답변 수정" aria-label={`${question.label} 답변 수정`} onClick={() => onEdit(question.id)}><PencilLine size={14} aria-hidden="true" /></button>}
        </div>}
        {message.role === "assistant" && <MessageMeta text={text} at={message.at} />}
        {typed && labelled && answerEntry?.[1].status !== "unknown" && <p className={styles.messageStatus} data-read-as>{withRo(bubbleAnswerText(labelled, text))} 적었어요</p>}
        {/* 범위로 고른 금액('100만원 미만')은 범위 그대로 두고, 계산에 쓴 값만 작게 — 정한 금액처럼 보이지 않게(2026-11-16 점검) */}
        {labelled && rangeAnswerAmount(labelled, answerEntry?.[1]) !== null && <p className={styles.messageStatus} data-range-value>계산에는 {formatWon(rangeAnswerAmount(labelled, answerEntry?.[1])!)}을 써요</p>}
        {receipt && message.id === lastUserId && !notes.length ? <p className={styles.messageStatus} data-receipt>{receipt}</p>
          : message.id === industryAnswerId && replacedIndustry.size > 0 ? <p className={styles.messageStatus}>업종을 바꿨어요</p>
          : changedAnswerIds.has(message.id) && <p className={styles.messageStatus}>답을 바꿨어요</p>}
        {/* 질문으로 남긴 글은 아래 'AI 답변 받기'가 따로 안내한다 — 질문 말풍선에 '입력은 저장됨'을 붙이지 않는다 */}
        {margin?.anchor === message.id && <WorkLog card items={[margin]} unit="" />}
        {/* 다 정리된 메모에 '입력은 저장됨'을 붙이지 않는다 — 말풍선이 이미 남아 있다(2026-11-30). 실패 · 정리 중 · 확인 필요만 */}
        {notes.length > 0 && !notes.every(note => note.intent === "question") && notes.some(note => ["failed", "queued", "processing", "review"].includes(note.status)) && <p className={styles.messageStatus}>{notes.some(note => note.status === "failed") ? "입력은 저장됨 · 자동 정리는 미완료" : notes.some(note => note.status === "queued" || note.status === "processing") ? "입력은 저장됨 · 자동 정리 중" : "입력은 저장됨 · 정리한 내용 확인 필요"}</p>}
      </div>;
      })();
      if (!firstReplyAnchor && message.id === firstReplyId && turn) firstReplyAnchor = message.id;
      return { message, turn };
  });
  const resolve = (after: string | null | undefined) => after === FIRST_USER ? firstUser?.id ?? null : after === FIRST_REPLY ? firstReplyAnchor : after;
  const ordered = orderTimeline<ReactNode>([
    /* 인사 · '지금 어느 단계세요?'는 첫 화면에서 이미 다른 말로 지나갔다 — 대화 기록에 다시 깔지 않는다. 카드로 고른 단계는 손님이 실제로 누른 말이라 남긴다(2026-11-30) */
    ...(!typedStart ? [{ key: "@mode", place: { kind: "stored" as const, at: -Infinity }, value: <article key="@mode" className={styles.userMessage} data-coach-message="user"><p>{mode}</p></article> }] : []),
    ...turns.map(({ message, turn }) => ({ key: message.id, place: { kind: "stored" as const, at: timelineTime(message.at) }, value: turn })),
    ...items.map(item => item.place.kind === "local" ? { ...item, place: { ...item.place, after: resolve(item.place.after) } } : item),
  ]);
  return <>
    <div className={styles.chatHistory} aria-label="지금까지의 대화">
      {ordered.filter(entry => entry.region === "history").map(entry => <Fragment key={entry.key}>{entry.value}</Fragment>)}
    </div>
    {ordered.filter(entry => entry.region === "end").map(entry => <Fragment key={entry.key}>{entry.value}</Fragment>)}
  </>;
}

/** ConversationHistory items 의 after 이름표 — 손님 첫 말 바로 뒤 */
export const FIRST_USER = "@first-user";
/** ConversationHistory items 의 after 이름표 — 첫 AI 답 자리('이렇게 알아들었어요') */
export const FIRST_REPLY = "@first-reply";

/**
 * 먼저 채운 값 안내의 '다르면 눌러서 고칠 수 있어요' — 일반 모드 대화 중에는 채운 값을 보이지 않아(2026-11-28) 누를 곳이 없었다.
 * 예전에 저장된 대화도 같은 말로 보이게 화면에서 바꾼다(서버 문구는 intake-core 의 GUESS_NOTICE · ESTIMATE_NOTICE).
 */
/** 먼저 채운 값 안내('나머지는 … 채웠어요') — 서버 문구는 intake-core 의 GUESS_NOTICE · ESTIMATE_NOTICE */
export function isFillNotice(text: string): boolean { return text.startsWith("나머지는 "); }
function fillNoticeText(text: string): string {
  return text.startsWith("나머지는 ") ? text.replace("다르면 눌러서 고칠 수 있어요.", FILL_NOTICE_TAIL) : text;
}

/**
 * '적어 주신 말로 이런 사업을 잡아 봤어요: …. 다르면 눌러서 고칠 수 있어요.' — 예전엔 글뿐이라 무엇을 누르라는 건지 몰랐다(2026-11-30 사장님).
 * 잡은 사업 한 줄을 누를 수 있는 알약(연필)으로 그려, 누르면 사업 설명 답을 고친다.
 */
function ShapedNotice({ business, onEdit }: { business: string; onEdit?: () => void }) {
  return <div className={styles.shapedNotice}>
    <p>{onEdit ? "적어 주신 말로 이렇게 잡아 봤어요. 다르면 눌러서 고쳐 주세요." : "적어 주신 말로 이렇게 잡아 봤어요."}</p>
    {onEdit ? <button type="button" className={styles.shapedPill} onClick={onEdit} aria-label={`잡은 사업 고치기: ${business}`}><span>{business}</span><PencilLine size={14} aria-hidden="true" /></button>
      : <span className={styles.shapedPill}><span>{business}</span></span>}
  </div>;
}

/**
 * 사업 이름 직접 적기 — 대화 입력칸과 같은 모양(둥근 흰 칸 + 오른쪽 둥근 보내기 ↑ + ✕). 예전엔 굵은 이중 테두리 입력칸과 '이 이름으로 · 취소' 단추라
 * 대화 화면과 따로 놀았다(2026-12-01 사장님: "괴상한 UIUX, 채팅이랑 동일한 디자인으로"). Enter 로 보내고 Esc 로 그만둔다.
 */
function NameComposer({ label, value, placeholder, disabled, canSend, onChange, onSubmit, onCancel }: { label: string; value: string; placeholder: string; disabled?: boolean; canSend: boolean; onChange: (value: string) => void; onSubmit: (event: FormEvent) => void; onCancel?: () => void }) {
  return <form className={styles.composerName} onSubmit={onSubmit}>
    <TextField className={styles.composerNameField} aria-label={label} maxLength={40} value={value} autoFocus placeholder={placeholder} enterKeyHint="send" onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Escape" && onCancel) { event.preventDefault(); onCancel(); } }} />
    {onCancel && <button type="button" className={styles.composerNameCancel} aria-label="직접 적기 그만두기" title="그만두기" onClick={onCancel}><X size={16} aria-hidden="true" /></button>}
    <button type="submit" className={styles.composerNameSend} aria-label="이 이름으로" title="이 이름으로" disabled={disabled || !canSend}><ArrowUp size={18} aria-hidden="true" /></button>
  </form>;
}

/** 말풍선 아이콘 줄의 복사(28 r999) — 복사하면 잠깐 체크로 바뀐다. 클립보드를 못 쓰면 아무 일도 하지 않는다 */
function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const timer = window.setTimeout(() => setDone(false), 1400); return () => window.clearTimeout(timer); }, [done]);
  return <button type="button" className={styles.messageEdit} title={done ? "복사했어요" : "복사"} aria-label={done ? "복사했어요" : "이 답변 복사"} onClick={() => { void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {}); }}>{done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}</button>;
}

export function AnswerHistory({ snapshot, drafts, onEdit, onKeepAsMemo, readOnly = false }: { snapshot: IntakeSnapshot; drafts: Record<string, AnswerDraft>; onEdit: (id: string) => void; onKeepAsMemo: (id: string) => void; readOnly?: boolean }) {
  const draftIds = Object.keys(drafts);
  const orphaned = draftIds.filter(id => !snapshot.questions.some(question => question.id === id) && !["business", "industry"].includes(id));
  const questions = snapshot.questions.filter(question => snapshot.intake.answers[question.id] || (question.fieldKey && snapshot.coach.fields.some(field => field.key === question.fieldKey && field.basis === "user")) || draftIds.includes(question.id));
  if (!questions.length && !orphaned.length) return null;
  return <>{orphaned.length > 0 && <section className={styles.recoveredDrafts} aria-labelledby="intake-recovered-heading"><h3 id="intake-recovered-heading">이전 질문에 입력한 내용</h3>{orphaned.map(id => <div key={id}><strong>{drafts[id].label || "이전 질문 답변"}</strong><p>{drafts[id].text || drafts[id].selected.join(", ") || "빈 답변"}</p><AppButton type="button" variant="text" className={styles.textButton} onClick={() => onKeepAsMemo(id)}>자유 메모로 가져오기</AppButton></div>)}</section>}{questions.length > 0 && <details className={styles.history}><summary>이전 답변 <span>{questions.length}</span></summary><ul>{questions.map(question => {
    const answer = snapshot.intake.answers[question.id];
    const labelled = answer && answer.status !== "unknown" ? Array.isArray(answer.value) ? answer.value.map(item => question.options?.find(option => option.value === item)?.label ?? item).join(", ") : question.options?.find(option => option.value === answer.value)?.label ?? (summaryAnswerText(question, answer.value, snapshot.candidateIdeas) || answerText(answer.value)) : "";
    /* 업종은 고른 세부 업종(화초 및 식물 소매업)을 앞에 — 큰 분류만 보이면 다른 걸 고른 줄 안다 */
    const value = answer ? answer.status === "unknown" ? "아직 정하지 않았어요" : question.id === "industry" && snapshot.ksic ? `${snapshot.ksic.name} · ${ksicSectorLabel(snapshot.ksic.code, snapshot.intake.sector, labelled)}` : labelled : coachFieldDisplay(snapshot.coach.fields.find(field => field.key === question.fieldKey)?.value ?? "");
    return <li key={question.id}><div><strong>{question.label}</strong><p>{plainText(value) || "아직 저장하지 않은 답변"}</p>{draftIds.includes(question.id) && <small>이 기기에 입력 중인 내용이 있어요</small>}</div>{!readOnly && <button className={styles.iconButton} type="button" title={`${question.label} 수정`} aria-label={`${question.label} 수정`} onClick={() => onEdit(question.id)}><PencilLine size={17} /></button>}</li>;
  })}</ul></details>}</>;
}

export function ExtractionReview({ snapshot, disabled, onCommand }: { snapshot: IntakeSnapshot; disabled: boolean; onCommand: (command: Pick<IntakeCommand, "action" | "candidateIds" | "rejectIds" | "overwriteIds">) => void }) {
  const [approvedVersion, setApprovedVersion] = useState<string | null>(null);
  const candidates = snapshot.intake.candidates.filter(candidate => candidate.status === "pending");
  const candidate = candidates[0];
  if (!candidate) return null;
  const conflict = candidateConflict(snapshot, candidate);
  const version = JSON.stringify([candidate.id, candidate.value, conflict.current, snapshot.coach.revision]);
  const approved = approvedVersion === version;
  const bulk = bulkCandidateIds(snapshot);
  return <section className={styles.review} aria-labelledby="intake-review-heading">
    <ChatSpeaker />
    <h3 id="intake-review-heading">메모의 이 내용을 반영할까요?</h3>
    <p className={styles.reviewRemaining}>확인할 내용 {candidates.length}개</p>
    <div className={styles.extractionTurn} key={candidate.id} aria-live="polite" aria-atomic="true">
      <strong>{COACH_FIELD_LABELS[candidate.fieldKey]}</strong>
      <ConversationText text={plainText(candidate.value) || "표시할 수 없는 값"} />
      {conflict.requiresOverwrite && <div className={styles.overwrite}>
        <p>{conflict.changed ? "그동안 바뀐 답변이 있어요. 바꾸기 전에 확인해 주세요." : "저장한 답변과 달라요."}</p>
        <p>현재 값: {plainText(conflict.current) || "미입력"}</p>
        <label><input type="checkbox" disabled={disabled} checked={approved} onChange={event => setApprovedVersion(event.target.checked ? version : null)} />현재 값을 이 내용으로 바꾸기</label>
      </div>}
      <details className={styles.disclosure}><summary>메모 원문 보기</summary><blockquote>{plainText(candidate.quote)}</blockquote></details>
    </div>
    <div className={styles.formActions}>
      <AppButton type="button" variant="secondary" className={styles.secondaryButton} disabled={disabled} onClick={() => onCommand({ action: "confirm-extraction", rejectIds: [candidate.id] })}><X size={17} aria-hidden="true" />반영하지 않기</AppButton>
      <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={disabled || conflict.requiresOverwrite && !approved} onClick={() => onCommand({ action: "confirm-extraction", candidateIds: [candidate.id], overwriteIds: conflict.requiresOverwrite ? [candidate.id] : [] })}><Check size={17} aria-hidden="true" />이 내용 반영</AppButton>
    </div>
    {/* 문서를 올리면 후보가 여럿 나온다 — 하나씩 누르지 않고 한 번에(고친 답은 나중에 말풍선에서 바꿀 수 있다) */}
    {bulk.length > 1 && <AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={() => onCommand({ action: "confirm-extraction", candidateIds: bulk })}>찾은 내용 {bulk.length}개 모두 반영</AppButton>}
  </section>;
}

export function SavedNotes({ snapshot, disabled, onExtract }: { snapshot: IntakeSnapshot; disabled: boolean; onExtract: () => void }) {
  const labels = { queued: "정리 대기", processing: "정리 중", review: "확인 필요", stored: "보관됨", failed: "정리 실패" };
  const notes = snapshot.intake.notes;
  if (!notes.length) return <p className={styles.muted}>저장한 메모가 없습니다.</p>;
  return <section className={styles.notes} aria-labelledby="intake-notes-heading"><div className={styles.sectionHeading}><h3 id="intake-notes-heading">저장한 메모</h3>{notes.some(note => ["failed", "queued"].includes(note.status)) && <AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={onExtract}>메모 정리</AppButton>}</div><ul>{[...notes].reverse().map(note => <li key={note.id}><div className={styles.noteMeta}><span data-failed={note.status === "failed"}>{labels[note.status]}</span><time dateTime={note.at}>{new Date(note.at).toLocaleDateString("ko-KR", { month: "short", day: "numeric" })}</time></div><p>{note.text}</p>{note.status === "failed" && <small>메모 원문은 저장되어 있습니다.</small>}</li>)}</ul></section>;
}

// 요약 칸의 사업 구조 이름 — '고객·지불자'·'시장 구조' 같은 말 대신 쉬운 말로(여정 점검 2026-10-23). 저장 값과 문서 쪽 이름(STRUCTURE_LABELS)은 그대로다
const STRUCTURE_AXIS_LABEL: Record<StructureAxis, string> = { payer: "돈을 내는 고객", offering: "파는 것", delivery: "고객에게 전하는 방식", revenue: "돈 버는 방식", sides: "고객 종류", license: "신고·허가" };
const STRUCTURE_VALUE_LABEL: Partial<Record<StructureAxis, Record<string, string>>> = {
  sides: { one: "고객 한 종류", two: "파는 쪽·사는 쪽 둘 다" },
  offering: { mixed: "여러 가지 섞음" },
  delivery: { mixed: "여러 방식 섞음" },
  revenue: { mixed: "여러 방식 섞음" },
};

const JOB_TITLES: Record<"extract" | "help" | "design" | "ideas" | "edit", string> = { edit: "바꿀 내용 정리 중", extract: "저장한 메모 정리 중", design: "사업 방향 정리 중", help: "AI 답변 작성 중", ideas: "새 사업 제안 받는 중" };
const monotonicNow = () => typeof performance !== "undefined" ? performance.now() : Date.now();

/*
 * 사업 방향 정리(30~40초) 진행 화면 — 코치 채팅용. 예전엔 회색 제목이 가만히 있다가 점 세 개 말풍선 뒤에 결과가 '짠' 하고
 * 나타나 멈춘 것처럼 보였다(소유자 피드백 2026-10-09). 마지막 답을 보낸 순간부터 막대와 단계 표시를 보여 준다.
 * 막대는 서버 기준 경과 시간으로 추정한 값이라 95%에서 멈추고, 끝나면 결과 화면으로 바뀐다. 오래 걸리면 그렇다고 말한다.
 */
export function DesignProgress({ snapshot, announce = false }: { snapshot: IntakeSnapshot; announce?: boolean }) {
  const job = snapshot.intake.job?.kind === "design" ? snapshot.intake.job : null;
  const active = !!job && (job.status === "queued" || job.status === "running");
  const serverElapsed = snapshot.jobClock?.elapsedMs;
  const base = active && job ? serverElapsed ?? Math.max(0, Date.now() - Date.parse(job.createdAt ?? job.updatedAt)) : 0;
  const [sync, setSync] = useState(() => ({ base, at: monotonicNow() }));
  const [, setTick] = useState(0);
  useEffect(() => { setSync({ base, at: monotonicNow() }); }, [job?.id, job?.status, serverElapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const timer = window.setInterval(() => setTick(value => value + 1), 500);
    return () => window.clearInterval(timer);
  }, []);
  const timing = snapshot.jobClock ?? INTAKE_JOB_TIMING.design;
  const elapsed = active && job ? sync.base + (monotonicNow() - sync.at) : 0;
  // 서버가 작업을 받기 전(마지막 답 저장 중)에도 첫 줄부터 보여 준다
  const view = active && job ? jobProgress(job.status, elapsed, timing.expectedMs, timing.limitMs) : { percent: 3, elapsedSeconds: 0, slow: false };
  /*
   * 기다리는 동안 — 지금 하는 일 목록(대표 결정 2026-11-17: 실제 신호만 · 쌓이는 목록). 예전엔 경과 시간으로 고정 네 단계 이름을 돌렸다(실제 단계와 무관).
   * 이제는 이 작업이 실제로 쓰는 사실(답 수 · 업종 가이드 · 직접 답한 숫자로 코드가 계산한 남는 돈과 본전)을 ✓ 줄로 쌓고,
   * 맨 아래에 AI가 하는 일 한 줄을 둔다. 끝나면 목록은 사라지고 결과와 작업 기록 한 줄이 남는다.
   */
  const narration = designNarration({ status: active && job ? job.status : null, elapsedMs: elapsed, answered: snapshot.coreAnswered, facts: snapshot.narration, slow: view.slow ? { seconds: view.elapsedSeconds } : null });
  const current = narration.lines.at(-1)?.text ?? "사업 방향 정리 중";
  /*
   * 2026-11-30 사장님: "1~2분 걸리면 이탈해도 되는지 안내도 없고, 어떤 과정을 하는지 표시가 안 돼서 진행 중인지도 모르겠어."
   * 그래서 접지 않는다(2026-11-29 의 접힌 한 줄 '생각 중 ›'을 바꾼다): 반짝이는 머리 줄 + 걸리는 시간,
   * 그 아래 지금 하는 일 목록(실제 신호로 쌓이는 ✓ 줄, 맨 아래 줄이 지금 하는 일), 마지막에 나가도 된다는 한 줄.
   * 나가도 된다는 말은 사실이다 — 운영에서는 정리가 서버 작업(Cloudflare Workflow, intake-http dispatchIntakeJob)으로 돌고 결과가 사업에 저장되어,
   * 다시 열면 그 결과가 여기 보인다. 희망 한마디 · 철학자의 말은 이 자리에 넣지 않는다(장식 없이 사실만). 머리 줄이 걸리는 시간을 말하므로 줄마다의 '보통 1~2분'은 뺀다.
   */
  /*
   * 2026-12-02 사장님: "로딩이 3개나 돌아가는 게 맞아? 진짜 복잡해 보여" — 머리 줄과 맨 아래 줄에 돌아가는 표시가 둘, 그 사이 ✓ 줄과 안내 줄까지 쌓였다.
   * 이제 돌아가는 표시는 머리 줄 하나. 아래는 회색 한 줄(가는 세로선 옆)에 지금 하는 일만 — 실제 신호(답 수 · 업종 기준 · 계산한 남는 돈과 본전)가
   * 드러날 때마다 그 줄이 바뀌고, 다 드러나면 AI가 하는 일을 보인다. 나가도 된다는 말(2026-11-30 요청)은 머리 줄 옆 작은 글씨로 합쳤다.
   */
  const slowNote = view.slow ? `평소보다 오래 걸려요 · ${view.elapsedSeconds}초` : "보통 1~2분 · 나가도 계속 정리해요";
  const facts = narration.lines.slice(0, -1), activeLine = narration.lines.at(-1);
  const revealing = job?.status === "running" && facts.length > 0 && facts.length - 1 >= Math.floor(elapsed / DESIGN_REVEAL_MS);
  const now = (revealing ? facts.at(-1) : activeLine) ?? activeLine;
  return <div className={styles.jobChat} data-kind="design" data-design-progress>
    <div className={styles.designWait}>
      <p className={styles.designWaitHead}><LoaderCircle size={15} className={styles.spinner} aria-hidden="true" /><span className={styles.speakerStatus}>사업 방향을 정리하고 있어요</span><small>{slowNote}</small></p>
      {now && <p className={styles.designWaitNow} data-work-now={now.id}>{now.text}</p>}
    </div>
    <span className={styles.srOnly} role="progressbar" aria-label="사업 방향 정리" aria-valuemin={0} aria-valuemax={100} aria-valuenow={view.percent} />
    {announce && <span className={styles.srOnly} role="status" aria-live="polite">사업 방향 정리 중 · {current}</span>}
  </div>;
}

/** 기다리는 동안의 한 줄 — 돌아가는 표시 + 지금 하는 일, 아래 회색 설명(가는 세로선 옆) */
/** '300만원' → '300만원으로' · '20시간' → '20시간으로' · '카페' → '카페로'(받침이 없거나 ㄹ이면 '로') */
function withRo(word: string): string {
  const code = word.trim().charCodeAt(word.trim().length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}(으)로`;
  return `${word}${code % 28 === 0 || code % 28 === 8 ? "로" : "으로"}`;
}

export function ThinkingLine({ title, note }: { title: string; note: string }) {
  return <div className={styles.thinking} data-thinking>
    <p className={styles.thinkingHead}><LoaderCircle size={16} className={styles.spinner} aria-hidden="true" /><span>{title}</span></p>
    <p className={styles.thinkingNote}>{note}</p>
  </div>;
}

/** Show server status and elapsed time without presenting an estimated completion percentage. */
export function JobProgress({ snapshot, announce = false, variant = "gauge" }: { snapshot: IntakeSnapshot; announce?: boolean; variant?: "gauge" | "chat" }) {
  const job = snapshot.intake.job;
  const active = !!job && (job.status === "queued" || job.status === "running");
  const serverElapsed = snapshot.jobClock?.elapsedMs;
  const base = active && job ? serverElapsed ?? Math.max(0, Date.now() - Date.parse(job.createdAt ?? job.updatedAt)) : 0;
  const [sync, setSync] = useState(() => ({ base, at: monotonicNow() }));
  const [, setTick] = useState(0);
  // 서버 응답이 올 때마다(2.5초 간격 확인 포함) 서버 기준 경과 시간으로 다시 맞춘다.
  useEffect(() => { setSync({ base, at: monotonicNow() }); }, [job?.id, job?.status, serverElapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setTick(value => value + 1), 500);
    return () => window.clearInterval(timer);
  }, [active]);
  if (!job || !active) return null;
  const timing = snapshot.jobClock ?? INTAKE_JOB_TIMING[job.kind];
  const view = jobProgress(job.status, sync.base + (monotonicNow() - sync.at), timing.expectedMs, timing.limitMs);
  const title = job.status === "queued" ? "요청을 접수했어요" : JOB_TITLES[job.kind];
  // In the conversation the job reads like the coach replying: current step beside the name, a typing bubble,
  // and elapsed time only once it runs longer than usual.
  if (variant === "chat") return <div className={styles.jobChat} data-kind={job.kind} data-job-chat>
    <ThinkingLine title={title} note={view.slow ? `평소보다 오래 걸리고 있어요 · ${view.elapsedSeconds}초` : job.kind === "design" ? "기본 질문이 끝나서 바로 정리를 시작했어요. 보통 1~2분 걸려요." : job.kind === "help" || job.kind === "ideas" || job.kind === "edit" ? "보낸 말은 저장돼 있어요. 나가도 답은 여기 남아요." : "답변은 저장돼 있어요. 나가도 결과는 여기 남아요."} />
    {announce && <span className={styles.srOnly} role="status" aria-live="polite">{title}</span>}
  </div>;
  return <div className={styles.jobProgress} data-kind={job.kind}>
    <div className={styles.jobProgressTitle}><LoadingStatus note={job.status === "queued" ? "요청을 접수했어요" : JOB_TITLES[job.kind]} announce={announce} /></div>
    <div className={styles.jobProgressBar} role="progressbar" aria-label={JOB_TITLES[job.kind]} aria-valuetext={job.status === "queued" ? "처리 대기 중" : "처리 중"}><span className={styles.indeterminateProgress} /></div>
    <small className={styles.jobProgressMeta}>{view.elapsedSeconds}초 경과{view.slow ? " · 처리 상태를 확인하고 있어요" : ""}</small>
    <small className={styles.jobProgressNote}>답변은 저장돼 있어요. 다시 들어오면 작업 상태와 결과를 확인할 수 있어요.</small>
  </div>;
}

/**
 * 지금 눌러야 할 다음 단계 하나. 사업안(방향 요약) → 계획서(전체 문서) → 계획서 열기 순서로 한 번에 하나만 보인다.
 * 작업이 돌고 있으면 버튼 자리에 진행 게이지가 나온다. secondary에는 선택형 구체화 버튼을 놓는다.
 */
export function NextStepAction({ snapshot, prepared, disabled, aiBusy, onDesign, onPrepare, secondary, announce = false, minimal = false, preparing = false, payNote, payLabel, loginNote = null, unpaid = false, reflect = "button" }: {
  snapshot: IntakeSnapshot; prepared: boolean; disabled: boolean; aiBusy: boolean; onDesign: () => void; onPrepare: () => void; secondary?: ReactNode; announce?: boolean;
  /**
   * 계획서가 이미 있을 때 '계획서에 반영하기'의 모양 — 작업실 PC 에서 오른쪽에 계획서 칸이 보이면 그 칸 위 파란 단추 하나만이라 두지 않고(none),
   * 계획서 칸이 안 보이면 대화 칸에 작은 글 링크(link). 휴대폰 · 예전 화면은 큰 단추(button) 그대로(r37 점검: 세 번 보였다 · 대표 결정 r42: chatReflectStyle)
   */
  reflect?: "button" | "link" | "none";
  /** '사업계획서 만들기' 아래 한 줄 — 결제 전이면 가격(웹), 이미 결제했으면 바로 작성. 없으면 기본 안내 */
  payNote?: string;
  /** 로그인하지 않은 손님이 '사업계획서 만들기'를 누른 뒤 단추 아래 한 줄 — 로그인 창은 부르는 쪽이 바로 띄운다. 오류가 아니라 안내라 같은 옅은 글자로 */
  loginNote?: string | null;
  /** 결제 전인 것을 확인한 사업 — 첫 항목만 받은 뒤의 단추가 결제 단추(결제 화면으로)가 된다 */
  unpaid?: boolean;
  /** 결제 단추 글자 — '결제하기 →'. '전체 받기'만으로는 결제인지 몰랐고 값은 아래 작은 글씨에 따로 있었다 · 값은 결제 화면이 알린다(대표 결정 2026-11-27) */
  payLabel?: string;
  /** '사업계획서 만들기'를 눌러 서버 확인·결제 화면 이동을 기다리는 중 — 단추가 그냥 흐려지기만 해 멈춘 줄 알았다(대표 지적 2026-10-16) */
  preparing?: boolean;
  /** 코치 채팅 결과 화면: 단계 표시·긴 설명 없이 버튼과 한 줄만(DesignResult 아래) */
  minimal?: boolean;
}) {
  const step = intakeNextStep(snapshot, prepared);
  if (!step) return null;
  // 게이지는 실제로 돌고 있는 작업이 있을 때만. 그 밖의 바쁜 상태(저장 중 등)에는 버튼을 잠깐 비활성으로 둔다.
  /*
   * 계획서 전 대화 답(묻는 말 · 바꿀 말 찾기 — edit · help)은 단계 작업이 아니다 — 단추 칸은 그대로 두고(눌림만 잠깐 막음) 대화 끝 입력 중 점이 답을 기다린다.
   * 예전엔 이때 결과 카드 안에 '요청을 접수했어요 · 1초 경과' 게이지와 단계 표가 떠서 "이게 최선이야?" 하나에 화면이 바뀌었다(2026-12-01 사장님).
   */
  const chatJob = !snapshot.hasDocuments && (snapshot.intake.job?.kind === "edit" || snapshot.intake.job?.kind === "help");
  const jobActive = !chatJob && ["queued", "running"].includes(snapshot.intake.job?.status ?? "");
  const locked = disabled || aiBusy;
  /*
   * 두 단계를 분명히 나눈다. 1단계 결과(사업 방향 요약)가 계획서처럼 보여서
   * "이미 계획서가 나왔는데 또 만들라고?" 하는 혼동이 있었다(사용자 피드백).
   */
  const sectionCount = chaptersForType(snapshot.planType).reduce((total, chapter) => total + chapter.sections.length, 0);
  const hint = step === "design" ? "먼저 답변을 바탕으로 사업 방향을 한 장으로 요약해요. 사업계획서 문서는 다음 단계에서 만들어요."
    : step === "prepare" ? `지금까지 만든 건 사업 방향 요약이에요. 이 버튼을 누르면 이 내용으로 정식 사업계획서 문서를 작성해요. 전체는 ${sectionCount}개 항목(재무표 포함)이고, 결제 전에는 첫 항목만 먼저 써서 보여 드려요. 나머지는 결제한 뒤에 이어서 써요. 몇 분 걸리고, 다 되면 바로 열 수 있어요.`
    : "사업계획서 문서는 언제든 다시 열 수 있어요.";
  const reapply = step === "prepare" && snapshot.hasDocuments && snapshot.documentStatus === "stale";
  // 결제 전인데 답을 고쳤으면 결제가 다음 단계다 — 결제 전에는 다시 써 주지 않고, 결제하면 고친 내용으로 전체를 쓴다(2026-11-29 운영: 단추가 사라지거나 '무료 5번 남음'이 떴다)
  if (step === "prepare" && snapshot.hasDocuments && reapply && unpaid && !jobActive) return <div className={styles.rewriteAction} data-step={step} data-pay-cta><AppButton type="button" variant="primary" className={styles.primaryButton} disabled={locked} onClick={onPrepare}><FileText size={18} aria-hidden="true" />{payLabel ?? "결제하기 →"}</AppButton></div>;
  // 바뀐 내용은 없고 아직 안 쓴 항목만 남았으면(결제 전 첫 항목만 있음, 작성 중 실패) 남은 항목만 이어서 쓴다(이미 쓴 항목은 다시 쓰지 않는다)
  if (step === "prepare" && snapshot.hasDocuments && !reapply && snapshot.missingSections) return <div className={styles.rewriteAction} data-step={step} data-pay-cta={unpaid && !jobActive || undefined}>{jobActive ? <JobProgress snapshot={snapshot} announce={announce} /> : <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={locked} onClick={onPrepare}><FileText size={18} aria-hidden="true" />{unpaid ? payLabel ?? "결제하기 →" : `남은 ${snapshot.missingSections}개 항목 이어서 작성하기`}</AppButton>}</div>;
  if (minimal && !jobActive && (step === "prepare" && !snapshot.hasDocuments || step === "open")) return <div className={styles.resultAction} data-step={step}>
    {step === "prepare" ? <AppButton type="button" variant="primary" size="large" className={styles.primaryButton} disabled={locked || preparing} aria-busy={preparing || undefined} onClick={onPrepare}>{preparing ? <><Spinner />사업계획서 준비하고 있어요</> : <><FileText size={18} aria-hidden="true" />사업계획서 만들기</>}</AppButton>
      : <AppButton variant="primary" className={styles.primaryButton} href={`/plan/document?planId=${encodeURIComponent(snapshot.planId)}`}><FileText size={18} aria-hidden="true" />사업계획서 열기</AppButton>}
    {step === "prepare" && <small className={styles.nextStepHint} role={preparing || loginNote ? "status" : undefined}>{preparing ? "잠시만요. 곧 시작해요." : loginNote ?? payNote ?? "몇 분 걸려요."}</small>}
  </div>;
  /*
   * 결제한 계획서는 AI로 다시 쓰지 않는다(대표 결정 2026-11-30) — 예전 '계획서에 반영하기' 확인창 단추가 있던 자리.
   * 결제 뒤에는 답도 바뀌지 않아(서버 paid_locked) 보통 오지 않는다. 돌고 있는 작업이 있으면 그 진행만 보인다.
   */
  if (step === "prepare" && snapshot.hasDocuments) return jobActive && reflect !== "none" ? <div className={styles.rewriteAction} data-step={step}><JobProgress snapshot={snapshot} announce={announce} /></div> : null;
  return <div className={styles.nextStep} data-active data-step={step}>
    <ol className={styles.stepper} aria-label="진행 단계">
      <li data-state={step === "design" ? "current" : "done"}>{step === "design" ? <span>1</span> : <Check size={13} aria-hidden="true" />}사업 방향 요약</li>
      <li data-state={step === "prepare" ? "current" : step === "open" ? "done" : "todo"}>{step === "open" ? <Check size={13} aria-hidden="true" /> : <span>2</span>}사업계획서 문서 작성</li>
    </ol>
    {jobActive ? <JobProgress snapshot={snapshot} announce={announce} /> : <div className={styles.nextStepRow}>
      {step === "design" && <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={locked} onClick={onDesign}>사업 방향 정리하기</AppButton>}
      {step === "prepare" && <AppButton type="button" variant="primary" className={styles.primaryButton} disabled={locked || preparing} aria-busy={preparing || undefined} onClick={onPrepare}>{preparing ? <><Spinner />사업계획서 준비하고 있어요</> : <><FileText size={18} aria-hidden="true" />사업계획서 문서 작성하기</>}</AppButton>}
      {step === "open" && <AppButton variant="primary" className={styles.primaryButton} href={`/plan/document?planId=${encodeURIComponent(snapshot.planId)}`}><FileText size={18} aria-hidden="true" />사업계획서 문서 열기</AppButton>}
      {secondary}
    </div>}
    {!jobActive && step === "prepare" && !snapshot.hasDocuments && loginNote ? <small className={styles.nextStepHint} role="status">{loginNote}</small>
      : !jobActive && <small className={styles.nextStepHint}>{hint}</small>}
  </div>;
}

/** 현재 입력 기준으로 만든 설계의 첫 화면 문구. 입력이 바뀌어 설계가 낡았거나 옛 설계면 없다 */
export function currentIdentity(snapshot: IntakeSnapshot) {
  const design = snapshot.coach.design;
  return design && design.sourceRevision === (snapshot.coach.documentRevision ?? snapshot.coach.revision) ? design.identity : undefined;
}

/*
 * '아, 이 사업!' — 설계가 끝나면 무슨 사업인지 한 줄로 크게 보여 주고 이름 후보를 고르게 한다.
 * 예전에는 처음 적은 문장이 그대로 사업명이 되고 제안 본문만 이어져서, 결과가 좋아도 "이게 뭐지" 싶었다.
 * 이름을 고르면 사업 이름만 바뀌고(정리한 방향·계획서는 그대로) 이후 만드는 계획서에 그 이름이 들어간다.
 */
export function BusinessIdentityHero({ snapshot, disabled, onName, compact = false }: { snapshot: IntakeSnapshot; disabled?: boolean; onName?: (name: string) => void; compact?: boolean }) {
  const identity = currentIdentity(snapshot);
  const [custom, setCustom] = useState<string | null>(null);
  if (!identity) return null;
  const current = snapshot.coach.business.name;
  const submitCustom = (event: FormEvent) => { event.preventDefault(); const name = (custom ?? "").replace(/\s+/g, " ").trim(); if (name && onName) { onName(name); setCustom(null); } };
  return <section className={`${styles.identity} ${compact ? styles.identityCompact : ""}`} aria-label="사업 한 줄 정리">
    <p className={styles.identityKicker}>사업 방향 <StatusBadge tone="neutral">AI 초안</StatusBadge></p>
    <h2 className={styles.identityHeadline}>{identity.headline}</h2>
    <p className={styles.identityPitch}>{identity.pitch}</p>
    {!compact && onName && <div className={styles.identityNames}>
      <h3>사업 이름은 이건 어때요?</h3>
      <div className={styles.identityChoices}>
        {identity.names.map(item => {
          const chosen = item.name === current;
          return <button key={item.name} type="button" aria-pressed={chosen} disabled={disabled || chosen} onClick={() => onName(item.name)}>
            <strong>{chosen && <Check size={15} aria-hidden="true" />}{item.name}</strong><small>{item.why}</small>
          </button>;
        })}
      </div>
      {custom === null
        ? <AppButton type="button" variant="text" className={styles.textButton} disabled={disabled} onClick={() => setCustom(identity.names.some(item => item.name === current) ? "" : current)}><PencilLine size={15} aria-hidden="true" />직접 정하기</AppButton>
        : <NameComposer label="사업 이름 직접 입력" value={custom} placeholder="예: 새벽커피" disabled={disabled} canSend={!!custom.trim()} onChange={setCustom} onSubmit={submitCustom} onCancel={() => setCustom(null)} />}
      <small className={styles.identityNote}>지금 이름: <b>{current}</b> · 고른 이름은 앞으로 만드는 계획서에 들어가요. 실제로 쓰기 전에 키프리스(kipris.or.kr)에서 같은 상표가 있는지 확인해 주세요.</small>
    </div>}
  </section>;
}

/*
 * 코치 채팅의 1단계 결과 — 사업 이름 추천과 직접 수정하기, 사업 방향 요약만 둔다. 그 아래 '사업계획서 만들기'(결제로 이어짐) 하나.
 * 예전엔 'AI 제안' 아이콘, 이름마다 붙은 이유, 상표 안내, 제안 이유 펼치기까지 붙어 읽기 어려웠다(소유자 피드백 2026-10-09).
 * 자세한 제안 이유·확인할 내용은 요약 패널(DesignDirection)에 그대로 남아 있다.
 */
export function DesignResult({ snapshot, disabled, onName, onStartOption }: { snapshot: IntakeSnapshot; disabled?: boolean; onName?: (name: string) => void; onStartOption?: (index: number) => void }) {
  const identity = currentIdentity(snapshot);
  const [custom, setCustom] = useState<string | null>(null);
  // 운영 중인 사업은 이미 이름이 있다 — 새 이름을 앞세우지 않고, 원하면 펼쳐서 본다
  const operating = snapshot.intake.mode === "operating";
  const [showNames, setShowNames] = useState(!operating);
  const design = snapshot.coach.design;
  if (!identity || !design) return null;
  const current = snapshot.coach.business.name;
  // 추천 이름을 눌렀다가도 처음 이름으로 돌아갈 수 있게 칩으로 남긴다(이름 바꾸기는 40자까지)
  const original = snapshot.intake.originalName && snapshot.intake.originalName !== current && snapshot.intake.originalName.length <= 40 ? snapshot.intake.originalName : null;
  const submitCustom = (event: FormEvent) => { event.preventDefault(); const name = (custom ?? "").replace(/\s+/g, " ").trim(); if (name && onName) { onName(name); setCustom(null); } };
  /*
   * 운영 중인 가게는 AI 이름 추천보다 지금 쓰는 가게 이름이 먼저다 — 칸을 바로 보여 주고 고치면 저장한다(여정 점검 2026-10-22).
   * 추천 이름은 '새 이름 추천 보기'로만 펼친다.
   */
  /*
   * 아직 실제 가게 이름을 받지 않았으면(사장님이 정한 적 없음) 사업 설명 앞부분이나 AI가 지은 이름을 칸에 미리 넣지 않는다 — 빈 칸으로 실제 이름을 묻는다
   * (2026-11-16 점검: 운영 중인 가게인데 '동네 직장인 기준의…' 같은 설명 조각이 가게 이름 칸에 들어가 있었다).
   */
  const askShopName = operating && !snapshot.coach.business.nameConfirmed;
  const shownName = custom ?? (askShopName ? "" : current);
  const shopName = shownName.replace(/\s+/g, " ").trim();
  /*
   * 2026-11-30 사장님: "처음부터 다 열리게 해, 접기 버튼이 있어서 더 없어 보여. 강조만 노란 펜으로 칠해서 맥락만 보여 주면 되잖아."
   * 그래서 접는 줄('사업 방향 · 열기')과 글 접기('전체 내용 보기')를 없애고 모든 칸을 처음부터 펼친다(2026-11-29 시안 #487 의 접힌 카드를 바꾼다).
   * 칸은 한 규칙으로만 그린다: 같은 작은 머리 글자 + 본문, 칸 사이는 가는 선과 같은 세로 간격(resultPart). 카드 안 · 밖으로 나뉘지 않는다.
   * 뒤에 오는 '제가 정한 값'(BusinessIntake)도 같은 칸 모양이다. 핵심 숫자 · 낱말은 노란 형광펜(KeyMarked).
   */
  const marks = [current];
  /* 칸 머리 앞에는 모든 칸이 같은 표시 하나(CSS 의 파란 짧은 막대) — 칸마다 다른 그림은 두지 않는다(2026-11-30 사장님: "통일된 걸로") */
  const part = (label: string, body: ReactNode, key = label) => <div key={key} className={styles.resultPart}><h3 className={styles.resultLabel}>{label}</h3>{body}</div>;
  const text = (value: string) => <p className={styles.resultText}><KeyMarked text={value} words={marks} className={styles.keyMark} /></p>;
  const headline = <p className={styles.resultHeadline}><KeyMarked text={identity.headline} className={styles.keyMark} /></p>;
  /*
   * AI 추천 다른 시작 방법(2026-11-30 사장님: "이렇게도 변경이 가능해요 하면서 여러 시나리오를 주고 선택하게") — 고르면 '이렇게 시작해요' · '먼저 해볼 일'이 그 안으로 바뀐다(AI 다시 부르지 않음, intake-service start-option).
   * 먼저 해볼 일까지 있는 안만 보인다(예전 설계의 대안은 고를 수 없다). 계획서를 쓴 뒤에는 보이지 않는다.
   */
  const choosable = onStartOption && !snapshot.hasDocuments ? design.alternatives.map((item, index) => ({ ...item, index })).filter(item => item.action && item.doneWhen) : [];
  const startOptions = choosable.length > 0 && <div className={styles.startOptions} role="group" aria-label="다른 시작 방법">
    <p className={styles.startOptionsHead}><Lightbulb size={15} aria-hidden="true" />AI 추천: 이렇게도 시작할 수 있어요</p>
    {choosable.map(item => <button key={item.index} type="button" className={styles.startOption} disabled={disabled} onClick={() => onStartOption?.(item.index)}>
      <b>{item.name}</b><span><KeyMarked text={item.scope} className={styles.keyMark} /></span><small>이 방법으로 바꾸기<ChevronRight size={14} aria-hidden="true" /></small>
    </button>)}
  </div>;
  if (operating) return <section className={styles.result} aria-label="결과" data-result-open>
    {part(askShopName ? "지금 쓰는 가게 이름을 알려 주세요" : "지금 가게 이름", <>
      {onName ? <form className={styles.identityCustom} onSubmit={event => { event.preventDefault(); if (shopName && (askShopName || shopName !== current)) { onName(shopName); setCustom(null); } }}>
          <TextField aria-label="지금 가게 이름" maxLength={40} value={shownName} onChange={event => setCustom(event.target.value)} placeholder="간판에 적힌 이름 (예: 망원 아침빵집)" />
          <AppButton type="submit" variant="secondary" className={styles.secondaryButton} disabled={disabled || !shopName || !askShopName && shopName === current}>이 이름으로</AppButton>
        </form> : <p className={styles.resultNameText}>{businessDisplayName(current)}</p>}
      <small className={styles.identityNote}>{askShopName ? "간판·스토어에 쓰는 이름을 적으면 계획서와 홈페이지에 그 이름이 들어가요. 적기 전까지는 임시 이름으로 둬요." : "계획서와 홈페이지에 이 이름이 들어가요."}</small>
      {onName && <div className={styles.resultNames} role="group" aria-label="추천 이름">
        {showNames ? identity.names.filter(item => item.name !== current).map(item => <button key={item.name} type="button" className={styles.chip} disabled={disabled} onClick={() => { setCustom(null); onName(item.name); }}>{item.name}</button>)
          : <button type="button" className={styles.chip} disabled={disabled} onClick={() => setShowNames(true)}>새 이름 추천 보기</button>}
      </div>}
    </>, "name")}
    {part("사업 방향", headline)}
    {part("이렇게 바꿔 봐요", <>{design.startingPlan.name && <p className={styles.resultNameText}>{design.startingPlan.name}</p>}{text(design.startingPlan.scope)}{startOptions}</>)}
    {part("먼저 해볼 일", text(design.nextAction.action))}
  </section>;
  return <section className={styles.result} aria-label="결과" data-result-open>
    {part("사업 방향", headline)}
    {/*
      * 사업 이름 — 고를 수 있는 단추 줄(2026-11-30 사장님: "눌러 보기 전까지 강조도 없고 이게 제목인지… 직접 수정하기는 옆 글씨랑 차이도 없어 헷갈린다").
      * 처음 이름 · AI 후보 · 지금 이름이 모두 테두리 있는 단추이고, 지금 고른 이름은 ✓ + 파란 테두리(aria-pressed). '직접 적기'는 연필 아이콘 글 단추라 이름처럼 보이지 않는다.
      */}
    {part("사업 이름", onName ? <>
      <div className={styles.nameOptions} role="group" aria-label="사업 이름 고르기">
        {/* 지금 이름이 맨 앞 — 고른 것이 먼저 보이고, 그 옆이 바꿀 수 있는 후보. 고른 단추는 흐리게(disabled) 하지 않는다(눌린 표시만) */}
        {[...new Set([current, ...(original ? [original] : []), ...identity.names.map(item => item.name)])].map(name => {
          const chosen = name === current;
          return <button key={name} type="button" className={styles.nameOption} aria-pressed={chosen} disabled={disabled && !chosen} onClick={() => { if (!chosen) onName(name); }}>
            {chosen && <Check size={15} strokeWidth={2.6} aria-hidden="true" />}<span className={chosen ? styles.resultNameText : undefined}>{chosen ? businessDisplayName(current) : name}</span>{name === original && <small className={styles.chipNote}>처음 이름</small>}
          </button>;
        })}
      </div>
      {custom === null
        ? <button type="button" className={styles.nameWrite} disabled={disabled} onClick={() => setCustom(identity.names.some(item => item.name === current) ? "" : current)}><PencilLine size={15} aria-hidden="true" />직접 적기</button>
        : <NameComposer label="사업 이름 직접 입력" value={custom} placeholder="예: 새벽반찬" disabled={disabled} canSend={!!custom.trim()} onChange={setCustom} onSubmit={submitCustom} onCancel={() => setCustom(null)} />}
    </> : <p className={styles.resultNameText}>{businessDisplayName(current)}</p>)}
    {part("이렇게 시작해요", <>{design.startingPlan.name && <p className={styles.resultNameText}>{design.startingPlan.name}</p>}{text(design.startingPlan.scope)}{startOptions}</>)}
    {part("먼저 해볼 일", text(design.nextAction.action))}
  </section>;
}

/** `continued`: 바로 위에 사업 방향 카드(BusinessIdentityHero)가 있으면 같은 '사업 방향 요약' 머리말을 한 번 더 달지 않는다. */
export function DesignDirection({ snapshot, continued = false }: { snapshot: IntakeSnapshot; continued?: boolean }) {
  const design = snapshot.coach.design;
  if (!design || design.sourceRevision !== (snapshot.coach.documentRevision ?? snapshot.coach.revision)) return null;
  return <section className={styles.direction} aria-label="정리한 사업 방향">
    {!continued && <p className={styles.eyebrow}>사업 방향 요약</p>}
    <h3>{continued ? "이렇게 시작해요" : "이렇게 시작해 볼까요?"}</h3>
    <ConversationText text={design.startingPlan.scope} />
    <div className={styles.nextAction}><h3>먼저 해볼 일 하나 <small>선택 사항</small></h3><ConversationText text={design.nextAction.action} /></div>
    <details className={styles.disclosure}><summary>제안 이유와 실행 예시 보기</summary>
      <h4>제안 이유</h4><p>{design.startingPlan.whyThis}</p><p>{design.startingPlan.connectionToVision}</p>
      <h4>바로 쓸 문구</h4><p>{design.nextAction.usableText}</p><h4>완료 기준</h4><p>{design.nextAction.doneWhen}</p>
      {design.startingPlan.notIncluded.length > 0 && <><h4>이번에 포함하지 않은 것</h4><ul>{design.startingPlan.notIncluded.map((text, index) => <li key={index}>{text}</li>)}</ul></>}
      {design.assumptions.length > 0 && <><h4>아직 확인할 내용</h4><ul>{design.assumptions.map((item, index) => <li key={index}>{item.statement}<p>{item.howToCheck}</p></li>)}</ul></>}
    </details>
    {/* AI 결과 표시(인공지능기본법) — 제목 괄호 대신 맨 아래 한 줄로(대표 요청 2026-10-15: 'AI 제안, 검증 전' 꼬리표가 AI 같고 어색하다) */}
    <p className={styles.aiNote}>AI가 만든 초안이에요. 내 상황과 다르면 위의 내 답(연필)을 눌러 고쳐 주세요.</p>
  </section>;
}

export function BusinessSummary({ snapshot, disabled, aiBusy, prepared, onEdit, onDetails, onDesign, onPrepare, onStructure, showActions = true, readOnly = false }: {
  snapshot: IntakeSnapshot; disabled: boolean; aiBusy: boolean; prepared: boolean;
  onEdit: (questionId: string) => void; onDetails: () => void; onDesign: () => void; onPrepare: () => void; readOnly?: boolean;
  onStructure?: (patch: Partial<Pick<BusinessStructure, StructureAxis>>) => void;
  /** false면 다음 단계 버튼·상세 질문 버튼을 요약에 두지 않는다(대화 쪽이 이미 보여 주는 경우). */
  showActions?: boolean;
}) {
  const [structureEdit, setStructureEdit] = useState<StructureAxis | null>(null);
  const original = plainText(answerText(snapshot.intake.answers.business?.value ?? null)) || plainText(snapshot.coach.ideaOrigin?.text) || plainText(snapshot.coach.fields.find(field => field.key === "business" && field.basis === "user")?.value);
  const design = snapshot.coach.design;
  const staleDesign = !!design && design.sourceRevision !== (snapshot.coach.documentRevision ?? snapshot.coach.revision);
  const extraAnswers = snapshot.questions.filter(question => !snapshot.summary.some(item => item.id === (question.fieldKey ?? question.id)) && snapshot.intake.answers[question.id]);
  // 다음 단계: 기본 질문 완료 → 사업안 만들기 → (사업안이 현재 입력 기준이면) 계획서 만들기 → 결과물 열기
  const nextStep = intakeNextStep(snapshot, prepared);
  // 다음 단계 버튼은 화면에 한 곳에만 둔다. 대화의 마지막 정리 화면이 보여 주고 있으면(showActions=false) 요약에는 두지 않는다.
  const actions = showActions ? <div className={styles.summaryActions}>
      <NextStepAction snapshot={snapshot} prepared={prepared} disabled={disabled} aiBusy={aiBusy} onDesign={onDesign} onPrepare={onPrepare} />
      {prepared && <p role="status" className={styles.success}>계획서 작성을 시작했어요.</p>}
    </div> : null;
  const highlights = snapshot.summary.filter(item => ["customer", "offer", "budget"].includes(item.id) && item.basis !== "unknown" && plainText(item.value));
  const remaining = snapshot.summary.filter(item => !highlights.includes(item));
  const renderField = (item: IntakeSnapshot["summary"][number]) => {
    const question = snapshot.questions.find(question => question.id === item.id || question.fieldKey === item.id);
    const editableId = question?.id ?? (["business", "industry"].includes(item.id) ? item.id : null);
    const shown = plainText(item.value);
    const display = shown && question ? summaryAnswerText(question, item.basis === "unknown" ? null : shown, snapshot.candidateIdeas) || shown : shown;
    const ksic = item.id === "industry" && snapshot.ksic ? snapshot.ksic : null;
    // 업종 줄은 고른 세부 업종을 크게, 큰 분류와 코드는 아래 작은 줄로
    // 분류 코드는 보이지 않는다(손님에게 뜻 없는 숫자) — 큰 분류 이름만 작은 줄로
    const ksicLine = ksic && (display || shown) && (display || shown) !== ksic.name ? ksicSectorLabel(ksic.code, snapshot.intake.sector, display || shown) : null;
    const main = ksic ? ksic.name : display;
    return <div key={item.id}><dt><span>{item.label}</span>{item.basis === "proposal" || item.basis === "unknown" ? <small data-basis={item.basis}>{item.basis === "proposal" ? "AI 초안" : "아직 안 정함"}</small> : null}{editableId && !readOnly && <button type="button" className={styles.iconButton} aria-label={`${item.label} 수정`} title={`${item.label} 수정`} onClick={() => onEdit(editableId)}><PencilLine size={15} /></button>}</dt><dd><ConversationText text={main || "아직 정하지 않았어요"} />{ksicLine && <small className={styles.ksicNote}>{ksicLine}</small>}</dd></div>;
  };
  return <>
    <div className={styles.summaryHeading}><h2 id="intake-summary-heading">사업 요약</h2><p>{snapshot.coreComplete ? "기본 질문 입력 완료" : `기본 질문 ${snapshot.coreAnswered} / ${snapshot.coreTotal}`}</p></div>
    {snapshot.financialWarning && <div className={styles.financialWarning} role="note">
      <p>{snapshot.financialWarning.message}</p>
      {!readOnly && <div>{snapshot.financialWarning.fields.map(key => { const id = key === "price" ? "price" : key === "unitCost" ? "structure.unitCost" : "structure.cost"; const label = key === "price" ? "가격 다시 입력" : key === "unitCost" ? "변동비 다시 입력" : "고정비 다시 입력"; return <button key={key} type="button" className={styles.presetChip} disabled={disabled} onClick={() => { if (id.startsWith("structure.") && !snapshot.intake.detailsRequested) onDetails(); else onEdit(id); }}><PencilLine size={14} aria-hidden="true" />{label}</button>; })}</div>}
    </div>}
    {nextStep && actions}
    <BusinessIdentityHero snapshot={snapshot} compact />
    {original && <section className={styles.original}><h3>처음 적은 설명</h3><ConversationText text={original} /></section>}
    {highlights.length > 0 && <dl className={styles.summaryFields}>{highlights.map(renderField)}</dl>}
    {(remaining.length > 0 || extraAnswers.length > 0) && <details className={styles.summaryDetails} open><summary>다른 답변 보기 ·{remaining.length + extraAnswers.length}개</summary><dl className={styles.summaryFields}>{remaining.map(renderField)}{extraAnswers.map(question => <div key={question.id}><dt><span>{question.label}</span>{!readOnly && <button type="button" className={styles.iconButton} aria-label={`${question.label} 수정`} title={`${question.label} 수정`} onClick={() => onEdit(question.id)}><PencilLine size={15} /></button>}</dt><dd><ConversationText text={snapshot.intake.answers[question.id].status === "unknown" ? "아직 정하지 않았어요" : plainText(summaryAnswerText(question, snapshot.intake.answers[question.id].value, snapshot.candidateIdeas)) || plainText(answerText(snapshot.intake.answers[question.id].value)) || "아직 정하지 않았어요"} /></dd></div>)}</dl></details>}
    {!snapshot.summary.length && !extraAnswers.length && <p className={styles.muted}>아직 저장한 답변이 없습니다.</p>}
    {snapshot.structure && <details className={`${styles.structure} ${styles.summaryDetails}`}>
      <summary>고객·제공 방식 바꾸기</summary>
      <p className={styles.muted}>고르신 업종으로 짐작한 내용이에요. 직접 고른 내용은 따로 표시했어요.</p>
      {snapshot.structure.fallback === "unclassified" && <p className={styles.muted}>업종을 아직 정하지 않아 넓게 잡혀 있어요. 아래 항목을 직접 고르면 질문과 계산이 그대로 따라가요.</p>}
      {snapshot.structure.fallback === "compound" && <p className={styles.muted}>여러 업종이 섞인 사업으로 보여요. 매출이 가장 큰 업종을 기준으로 두고, 섞인 항목은 '여러 … 섞음'을 골라 주세요.</p>}
      <dl className={styles.summaryFields}>{STRUCTURE_AXES.map(axis => {
        const value = snapshot.structure!.values[axis] as string;
        const labels = { ...STRUCTURE_LABELS[axis] as Record<string, string>, ...STRUCTURE_VALUE_LABEL[axis] };
        const basis = snapshot.structure!.basis[axis];
        const open = structureEdit === axis;
        return <div key={axis}><dt><span>{STRUCTURE_AXIS_LABEL[axis]}</span><small>{basis === "user" ? "직접 선택" : "업종 기준"}</small>{onStructure && !readOnly && <button type="button" className={styles.iconButton} aria-label={`${STRUCTURE_AXIS_LABEL[axis]} 수정`} title={`${STRUCTURE_AXIS_LABEL[axis]} 수정`} aria-expanded={open} disabled={disabled} onClick={() => setStructureEdit(open ? null : axis)}><PencilLine size={15} /></button>}</dt>
          <dd>{labels[value] ?? value}{open && onStructure && <div className={styles.structureChips} role="group" aria-label={`${STRUCTURE_AXIS_LABEL[axis]} 선택`}>{Object.entries(labels).map(([key, label]) => <button key={key} type="button" className={styles.presetChip} data-selected={key === value || undefined} disabled={disabled} onClick={() => { setStructureEdit(null); if (key !== value) onStructure({ [axis]: key } as Partial<Pick<BusinessStructure, StructureAxis>>); }}>{label}</button>)}</div>}</dd></div>;
      })}</dl>
      {snapshot.structure.licenseHint && <p className={styles.muted}>{snapshot.structure.licenseHint}</p>}
    </details>}
    <details className={`${styles.financial} ${styles.summaryDetails}`}><summary>금액과 운영 수치 보기</summary><p>{readableFinancialSummary(snapshot)}</p></details>
    {/*
      상세 질문(수익 방식·업종별 수치) — 예전엔 여는 단추가 없어 아무도 답할 수 없었다.
      기본 질문을 마친 뒤 원하는 사람만. 답하면 손익 계산의 변동비·고정비가 정확해진다.
    */}
    {snapshot.coreComplete && !snapshot.intake.detailsRequested && <div className={styles.nextStepHint}>
      <button type="button" className={styles.presetChip} disabled={disabled} onClick={onDetails}><PencilLine size={14} aria-hidden="true" />더 자세히 답하기 (선택)</button>
      <small> 업종에 맞는 비용·매출 질문 몇 개로 손익 계산을 더 정확하게 해요.</small>
    </div>}
    {design && <details className={styles.design}><summary>AI 사업안{staleDesign ? " · 이전 입력 기준" : " · 제안"}</summary><h3>시작할 범위</h3><p>{design.startingPlan.scope}</p><p>{design.startingPlan.connectionToVision}</p><h3>제안 이유</h3><p>{design.startingPlan.whyThis}</p><h3>확인할 가정</h3><ul>{design.assumptions.map((assumption, index) => <li key={index}>{assumption.statement}<p>{assumption.howToCheck}</p></li>)}</ul></details>}
    {showActions && !nextStep && <small className={styles.nextStepHint}>{snapshot.coreComplete ? "사업 소개를 정하면 사업 방향을 정리할 수 있어요." : "기본 질문을 마치면 사업 방향을 정리할 수 있어요."}</small>}
    {(snapshot.hasDocuments || prepared) && <nav className={styles.artifactLinks} aria-label="저장한 결과물">{showActions || nextStep !== "open" ? <Link href={`/plan/document?planId=${encodeURIComponent(snapshot.planId)}`}><FileText size={17} aria-hidden="true" />계획서 열기<ChevronRight size={16} aria-hidden="true" /></Link> : null}<Link href={`/plan/workspace?planId=${encodeURIComponent(snapshot.planId)}`}>내 사업<ChevronRight size={16} aria-hidden="true" /></Link></nav>}
  </>;
}
