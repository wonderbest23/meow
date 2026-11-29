"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, List, Lock, X, FileDown, FileText, Presentation, Check, RotateCcw, RefreshCw, Download, MessageSquare, PenLine, Highlighter } from "lucide-react";
import { highlightAmounts } from "../../../lib/client/amount-highlight";
import BusinessAppChrome from "../BusinessAppChrome";
import InlineDocEditor, { withBodyHeadingLevels } from "../InlineDocEditor";
import PlanLoading from "../PlanLoading";
import { EmptyState } from "../BusinessEmptyState";
import frame from "../chat/page.module.css";
import styles from "./DocumentWorkspace.module.css";
import { StatusBadge } from "../../../components/status-badge";
import type { assembleSections } from "../../../lib/plan-builder/plan-store";
import type { EditState } from "./use-document-edits";
import { DocumentChapterHeading, DocumentReadHeading, DocumentSectionHeading } from "./DocumentReadContent";
import ChapterPicker from "./ChapterPicker";
import editorStyles from "../InlineDocEditor.module.css";
import DocumentSourceReview, { type DocumentReviewSource } from "./DocumentSourceReview";
import type { StoredSection } from "../../../lib/plan-builder/plan-store";
import type { ExecutiveSummary } from "../../../lib/plan-builder/executive-summary";
import ExecutiveSummaryView from "./ExecutiveSummaryView";
import EasyView, { GoodPoints } from "./EasyView";
import { firstSteps } from "../../../lib/plan-builder/first-steps";
import { useHomepageStatus } from "../use-homepage";
import { journeyNext, type HomepageStatus } from "../../../lib/plan-builder/journey";
import { loadState } from "../../../lib/plan-builder/plan-store";
import { PPT_GENERATION_VERIFIED } from "../../../lib/plan-builder/deck-availability";
import { FactCard, FactPopover, highlightFacts, pendingFactChanges, previewFactChanges, useFactEdit } from "./FactEdit";
import { RewriteConfirm } from "../chat/intake-ui/IntakePanels";
import { AppButton, type AppButtonSize } from "../../../components/app-button";
import { askConfirm } from "../../../components/confirm-dialog";
import { restoreRangeTildes } from "../../../lib/plan-builder/range-tildes";
import { withTableCellLabels } from "../../../lib/plan-builder/table-cells";
import { publishPlanView, sendStudioCommand, useStudioCommand, useStudioHeaderActions, useStudioHeaderCenter, useStudioNav, useStudioPane } from "../studio/StudioContext";
import paneHeader from "../workspace/PaneHeaderActions.module.css";
import { paneLinkCapture } from "./pane-link";
import { planChapterComposeRequest } from "../../../lib/plan-builder/studio-plan-edit";

/** Chat edits after the plan exists (phase B); the choice stays hidden until the server side is live. */
const EDIT_CHAT = process.env.NEXT_PUBLIC_INTAKE_EDIT_CHAT === "1";

type Format = "pdf" | "docx" | "pptx";

/* 작업실 PC 새 화면의 기준 폭 — 작업실(Studio.tsx WIDE_QUERY)과 같은 1024px */
const WIDE_QUERY = "(min-width: 1024px)";
function subscribeWide(callback: () => void) {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
const readWide = () => window.matchMedia(WIDE_QUERY).matches;
type Props = {
  title: string; planId: string | null; planType: string; ready: boolean;
  identity?: { headline: string; pitch: string };
  /** 일반 현황 — 첫 장 머리 아래 표(입력한 값만) */
  overview?: Array<{ label: string; value: string }>;
  completionKey: string | null;
  /** 모든 항목이 써졌는지 — 다음 단계 칸을 띄우는 기준 */
  allWritten?: boolean;
  grouped: Array<[string, ReturnType<typeof assembleSections>]>;
  numbering: Map<string, { num: string; chapterNum: number }>;
  isSample: boolean; coachHref: string | null; notice: string;
  /** 만드는 중이면 진행(완성 수·지금 쓰는 장) — 문서 위에 '쓰는 중' 표시 */
  writing?: { done: number; total: number; current: string | null; sections?: Array<{ key: string; title: string; done: boolean }> } | null;
  /** 방금 새로 받은 장 — 문단이 차례로 나타난다 */
  freshKeys?: ReadonlySet<string>;
  editStates: Record<string, EditState>;
  restoreKeys: string[]; onRestore: (key: string) => void; onRetrySave: (key: string) => void; onDiscardDraft: (key: string) => void;
  onSave: (key: string, html: string) => void;
  onDraft: (key: string, html: string) => void;
  exporting: Format | null; locked: boolean; accessPending: boolean; error: string | null;
  /** 결제 전 첫 항목만 있는 문서 끝에 붙이는 '남은 항목' 목차 — 무엇이 더 들어 있는지 보여 주고 결제로 잇는다 */
  lockedOutline?: { chapters: Array<{ id?: string; number: number; name: string; items: string[] }>; count: number; price: number; onPay: () => void } | null;
  accessError: boolean; onRetryAccess: () => void;
  deckStatus?: string; deckLabel?: string;
  /** 내려받기 — 파일을 받았으면 true(창을 닫고 '내려받았어요'를 잠깐 보인다) */
  onDownload: (format: Format, view?: "summary" | "detailed") => Promise<boolean> | boolean | void; canDownload: (format: Format, view?: "summary" | "detailed") => boolean;
  summary?: ExecutiveSummary | null; summaryError?: string;
  /** 만들지 못한 항목 이름(두 번 거절돼 건너뜀) — 문서 위에 알리고 다시 만들 길을 준다 */
  missing?: string[];
  reviewSource?: DocumentReviewSource | null;
  onReviewed?: (key: string, section: StoredSection, updatedAt: string) => void;
  /** The owner re-applied changed facts: the document is being rewritten, so restart the progress polling. */
  onReflected?: () => void;
  /** A fact was saved from the document; amounts may have been swapped into the text on the server. */
  onFactsSaved?: () => void;
};

/** 작업실 대화 칸(showPlan)이 계획서 칸을 1장 맨 위로 열 때 붙이는 주소 꼬리(#doc-top) */
const DOC_TOP_HASH = "doc-top";

/*
 * 작업실 계획서 칸 맨 위의 항목 지도(대표 결정 2026-11-29, 결제 뒤 화면 시안 B) — 다 씀 ✓ · 지금 쓰는 중 · 다시 씀 · 기다림.
 * 문서를 내리지 않아도 어디까지 왔는지 보인다. 다 쓴 항목을 누르면 그 항목으로 간다. 결제 전 첫 항목처럼 옛 글이 있는 항목은 '다시 씀'.
 */
function WritingMap({ sections, written, onJump }: { sections: Array<{ key: string; title: string; done: boolean }>; written: ReadonlySet<string>; onJump: (key: string) => void }) {
  const current = sections.find(section => !section.done)?.key;
  const done = sections.filter(section => section.done).length;
  return <nav className={styles.writingMap} aria-label={`사업계획서 작성 진행 ${done}/${sections.length}`} data-writing-map="">
    <div className={styles.writingMapBar} aria-hidden="true">{sections.map(section => <i key={section.key} data-s={section.done ? "done" : section.key === current ? "now" : undefined} />)}<span>{done}/{sections.length} 완료</span></div>
    <ol>{sections.map(section => {
      const state = section.done ? "done" : section.key === current ? "now" : written.has(section.key) ? "redo" : "wait";
      const label = state === "now" ? (written.has(section.key) ? "다시 쓰는 중" : "쓰는 중") : state === "redo" ? "다시 씀" : null;
      return <li key={section.key} data-s={state}>{state === "done" ? <button type="button" onClick={() => onJump(section.key)}><b aria-hidden="true">✓</b>{section.title}</button> : <span><b aria-hidden="true" />{section.title}{label && <em>{label}</em>}</span>}</li>;
    })}</ol>
  </nav>;
}

/** 쓰는 중 — 지금 쓰는 장 이름 뒤에 깜빡이는 커서, 아래로 글줄이 차오르는 듯한 자리 */
function WritingStatus({ done, total, current, slim = false }: { done: number; total: number; current: string | null; slim?: boolean }) {
  /*
   * 작업실(대화 칸이 옆에 있음)에서는 진행 수 · 막대 · '창을 닫아도' 안내를 대화 칸 한 곳에만 둔다(대표 결정 2026-11-29: 왼쪽·오른쪽 둘 다 보여 난잡했다).
   * 여기서는 문서 맨 아래 '지금 쓰는 장' 자리만 — 다 쓴 장이 위에서부터 차고, 그 아래에서 다음 장이 써지는 모양.
   * data-writing-card 를 달지 않는다 — 새 장 따라가기가 이 줄이 아니라 새 장 머리로 내려가게.
   */
  if (slim) return current ? <div className={styles.writingSlim} data-writing-slim="">
    <span className={styles.writingSlimLabel}>지금 쓰는 장</span>
    <p className={styles.writingSlimTitle}>{current}<i className={styles.caret} aria-hidden="true" /></p>
    <div className={styles.writingLines} aria-hidden="true"><i /><i /><i /></div>
  </div> : null;
  return <div className={styles.writing} role="status" aria-live="polite" data-writing-card="">
    <div className={styles.writingHead}><strong>사업계획서를 작성하고 있어요</strong><span>{done} / {total}</span></div>
    <progress value={done} max={total || 1} aria-label="작성한 항목" />
    {current && <p className={styles.writingNow}>지금 쓰는 중 · <b>{current}</b><i className={styles.caret} aria-hidden="true" /></p>}
    <div className={styles.writingLines} aria-hidden="true"><i /><i /><i /></div>
    <small>창을 닫아도 계속 써요.</small>
  </div>;
}

/**
 * 다음 단계 버튼 — 화면 맨 아래, 수정·내려받기 옆 늘 같은 자리에 하나만 둔다.
 * 오른쪽 칸·문서 위 카드·완료 알림에 흩어져 있던 다음 단계 안내를 여기 하나로 모았다(사용자 피드백 2026-10).
 */
/*
 * 건너뛰는 길 — 홈페이지보다 영업신고·사업자등록이 급한 사장님이 '개업 준비'를 바로 찾게(여정 점검 2026-10-22).
 * 아래 단추 줄은 두 개로 두고(대표 요청: 아래 단추 세 개는 이상하다), 완료 알림 안에 글 링크로 둔다.
 */
function SecondaryNext({ planId, homepage }: { planId: string; homepage: HomepageStatus }) {
  const plan = loadState().plans.find(item => item.id === planId);
  const secondary = plan ? journeyNext(plan, homepage).secondary : undefined;
  if (!secondary) return null;
  return <p className={styles.secondaryNext}><Link href={secondary.href}>{secondary.title} →</Link></p>;
}

function NextStepButton({ planId, homepage, header = false, size = "default" }: { planId: string; homepage: HomepageStatus; header?: boolean; size?: AppButtonSize }) {
  const plan = loadState().plans.find(item => item.id === planId);
  if (!plan) return null;
  const next = journeyNext(plan, homepage);
  /* 머리줄(PC) 단추는 이름만 — '다음 단계 · 홈페이지 만들기'의 앞말은 단추 자리가 이미 말한다(r37 글 점검). 낭독기는 aria-label 로 듣는다 */
  if (header) return <AppButton variant="primary" size="small" className={`${paneHeader.btn} ${paneHeader.primary}`} href={next.href} aria-label={`다음 단계: ${next.title}`}><b>{next.title}</b><ChevronRight size={16} aria-hidden="true" /></AppButton>;
  return <AppButton variant="primary" size={size} className={styles.nextButton} href={next.href}><span>다음 단계</span><b>{next.title}</b><ChevronRight size={20} aria-hidden="true" /></AppButton>;
}

/**
 * 결제 전 '나머지 장' 카드에 쓰는 '이 장에서 무엇을 받는지' 한 줄 — 장 이름만으로는 무엇이 들어 있는지 몰랐다(대표 지적 2026-11-27).
 * 사업마다 달라지는 숫자는 쓰지 않는다(아직 쓰지 않은 장이라 지어낸 값이 된다). 남은 항목에 따라 말이 맞게 고른다.
 */
function chapterGain(chapter: { id?: string; name: string; items: string[] }): string {
  const has = (title: string) => chapter.items.includes(title);
  switch (chapter.id) {
    case "overview": return "이 사업이 무엇을, 누구에게, 왜 하는지 한눈에";
    case "market": return has("핵심 고객") ? "무엇을 팔고 누가 사는지, 대표 손님이 사기까지의 흐름" : "무엇을 팔고 누구에게 파는지";
    case "objectives": return "숫자로 확인할 수 있는 목표";
    case "strategy": {
      const parts = ([["상품 전략", "무엇을 내세우고"], ["유통 전략", "어디서 팔고"], ["가격 전략", "얼마에 팔고"], ["홍보 전략", "어떻게 알리고"], ["인력 전략", "누구와 일하고"], ["출구 전략", "나중에 어떻게 거둘지"]] as const).filter(([title]) => has(title)).map(([, phrase]) => phrase);
      return parts.length ? parts.join(", ").replace(/고$/, "지") : chapter.items.join(" · ");
    }
    case "funding": return "필요한 돈과 쓸 곳";
    case "financials": return chapter.items.length === 1 && has("비용") ? "매달 나가는 돈 — 고정비와 변동비 정리" : "들어오고 나가는 돈을 표로 정리";
    case "summary": return has("12주 할 일과 매달 볼 숫자") ? "12주 동안 할 일과 매달 확인할 숫자" : "계획 전체를 한 장으로 요약";
    default: return chapter.items.join(" · ");
  }
}

export default function DocumentWorkspace(props: Props) {
  const { title, planId, grouped, ready, isSample, coachHref, onSave } = props;
  /* 작업실 안이면 머리줄·왼쪽 메뉴 없이 칸 본문만 그린다 — 목차는 문서 옆에, 다른 단계 링크는 탭 바꾸기로 */
  const pane = useStudioPane();
  const nav = useStudioNav();
  const paneActive = pane?.active ?? false;
  /*
   * 작업실 안(머리줄이 있는 작업실). PC(1024px 이상)는 새 화면(studioPc — 작업실 새 화면 2026-10-24): 왼쪽 목차 칸·도구 줄 대신
   * 칸 위 얇은 줄(문서 이름 · 상세/요약 · 직접 고치기), 머리줄 가운데 장 고르기 알약, 아래 가운데 떠 있는 장 넘기기.
   * 휴대폰과 작업실 밖(예전 /plan/document)은 그대로다.
   */
  const studioHeader = !!pane && !!nav?.setHeaderActions;
  const wide = useSyncExternalStore(subscribeWide, readWide, () => false);
  const studioPc = studioHeader && wide;
  const [chapter, setChapter] = useState(0);
  const [continuous, setContinuous] = useState(false);
  const [editing, setEditing] = useState(false);
  const [summaryMode, setSummaryMode] = useState(false);
  const [modal, setModal] = useState<"toc" | "download" | "edit" | null>(null);
  /*
   * 계획서가 있는 사업의 "수정하기"(소유자 결정 2026-10-07): 본문 전체 자유 편집 대신 핵심 사실만 고친다.
   * 고친 내용은 모아 두었다가 "계획서에 반영하기" 한 번으로 다시 쓴다 — 항목마다 전체를 다시 쓰지 않도록.
   */
  const factEditable = !!coachHref && !!planId && !isSample;
  const [factMode, setFactMode] = useState(false);
  const [factPick, setFactPick] = useState<{ id: string; rect: DOMRect } | null>(null);
  /* 위 '바꾼 답이 아직 계획서에 들어가지 않았어요' 안내의 반영 단추도 같은 확인창을 바로 연다 — 사업 정보를 미리 불러 둔다 */
  const facts = useFactEdit(planId, factEditable && (factMode || Boolean(props.notice)));
  /*
   * 작업실 안에서는 칸이 살아 있는 채로 주소만 바뀐다(대화 칸의 '직접 고치기' 링크 등). 이 칸으로 오는 링크마다
   * 이동 번호(paneNav)가 오르므로, 칸이 보이는 동안 번호가 바뀌면 주소를 다시 읽는다 — 이미 보이는 칸에서도 고치기가 열린다.
   * 같은 번호로는 한 번만(탭을 오갈 때마다 다시 열리지 않게).
   */
  const paneNav = pane?.nav ?? 0;
  const handledEdit = useRef<number | null>(null);
  useEffect(() => {
    if (!factEditable || new URLSearchParams(location.search).get("edit") !== "facts") return;
    if (pane) {
      if (!paneActive || handledEdit.current === paneNav) return;
      handledEdit.current = paneNav;
      setSummaryMode(false);
    }
    setFactMode(true);
  }, [factEditable, paneActive, paneNav]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickFact = (target: EventTarget | null) => {
    const mark = target instanceof Element ? target.closest<HTMLElement>("mark[data-fact]") : null;
    if (mark) setFactPick({ id: mark.dataset.fact!, rect: mark.getBoundingClientRect() });
  };
  async function reflectFacts() {
    const result = await facts.post({ action: "prepare" });
    if (result) { setFactMode(false); setFactPick(null); props.onReflected?.(); }
  }
  /* 반영이 잠시 실패했을 때 안내 옆 [다시 시도] — 확인창 없이 같은 요청을 다시(대화 칸 알림과 같다 · 대표 결정 r42) */
  const retryReflect = () => void reflectFacts();
  const [celebrate, setCelebrate] = useState(false);
  /* 내려받은 뒤 잠깐 보이는 알림 */
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 2600); return () => clearTimeout(timer); }, [toast]);
  // 쉽게 보기에서 받는 파일은 계획서 전체다 — 처음 보는 화면이 쉽게 보기라 여기서 받은 파일이 한 장짜리면 돈 낸 사람이 놀란다. 쉽게 보기가 없는 계획은 예전처럼 한 장 요약
  const summaryDownload = summaryMode && !!props.summary && !props.summary.easy;
  async function download(format: Format) {
    const view = summaryDownload ? "summary" as const : "detailed" as const;
    const done = await props.onDownload(format, view);
    if (done === true) { setModal(null); setToast("내려받았어요"); }
  }
  const announced = useRef<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  /* 금액 · 비율 형광펜 — 켜고 끄기는 이 기기에 기억한다(기본 켬) */
  const [emphasis, setEmphasis] = useState(true);
  useEffect(() => { try { if (localStorage.getItem("oneul-plan-emphasis") === "off") setEmphasis(false); } catch { /* 못 읽으면 켠 채로 */ } }, []);
  /* 본문 칸은 문서를 불러온 뒤에 생긴다 — 생긴 칸을 상태로 받아 그때 칠한다 */
  const [scrollNode, setScrollNode] = useState<HTMLDivElement | null>(null);
  useEffect(() => highlightAmounts(scrollNode, emphasis && !factMode && !summaryMode), [scrollNode, emphasis, factMode, summaryMode]);
  /*
   * 실제로 내려가는 상자 — 작업실 칸 안에서는 본문(.scroll)이 아니라 바깥 칸(studio-panel-*)이 내려간다.
   * 본문이 따로 스크롤 상자이던 때는 그 위에서 휠·손가락이 먹지 않았다(오른쪽 칸 따라가기 점검 2026-10-24).
   */
  const scroller = () => scroll.current?.closest<HTMLElement>('[id^="studio-panel-"]') ?? scroll.current;
  /*
   * 폰에서 표 크게 보기 — 좁은 화면에서 표는 옆으로 밀어야 보여서 끝까지 읽기 어려웠다.
   * 읽기 중인 표를 누르면 그 표만 전체 화면으로 띄운다(고치는 중에는 칸을 눌러야 하니 띄우지 않는다).
   */
  const [zoomTable, setZoomTable] = useState<string | null>(null);
  const zoomDialog = useRef<HTMLDialogElement>(null);
  const zoomPressOnBackdrop = useRef(false);
  const zoomBody = useRef<HTMLDivElement>(null);
  /*
   * PDF처럼 처음엔 표 전체를 화면 폭에 맞춰 줄여 보여 주고, '크게 보기'면 원래 크기로 상하좌우 스크롤.
   * 맞추면 60%보다 작아지는 넓은 표는 글자가 읽히지 않으므로(실제 생성 2026-10-22: '12주 할 일' 표가 4px 글자) 처음부터 크게 보기로 연다.
   */
  const [zoomFit, setZoomFit] = useState(true);
  const [zoomScale, setZoomScale] = useState(1);
  const zoomModeChosen = useRef(false);
  useEffect(() => {
    if (!zoomTable) return;
    zoomModeChosen.current = false;
    const measure = () => {
      const body = zoomBody.current, table = body?.querySelector("table");
      if (!body || !table) return;
      const available = body.clientWidth - 32;
      const scale = Math.min(1, available / Math.max(1, table.scrollWidth));
      setZoomScale(scale);
      if (!zoomModeChosen.current) { zoomModeChosen.current = true; if (scale < 0.6) setZoomFit(false); }
    };
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", measure); };
  }, [zoomTable]);
  useEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const open = (event: MouseEvent) => {
      if (!window.matchMedia("(max-width: 640px)").matches) return;
      /* 표 위 구석의 확대 그림(표 감싸개의 ::before)을 눌러도 그 표를 띄운다 */
      const target = event.target as Element | null;
      const table = target?.closest?.(".tiptap[contenteditable=false] table") ?? target?.closest?.(".tiptap[contenteditable=false] .tableWrapper")?.querySelector("table");
      if (table) { setZoomFit(true); setZoomScale(1); setZoomTable(table.outerHTML); }
    };
    node.addEventListener("click", open);
    return () => node.removeEventListener("click", open);
  }, [ready]);
  useEffect(() => { if (zoomTable && zoomDialog.current && !zoomDialog.current.open) zoomDialog.current.showModal(); }, [zoomTable]);
  /* 계획서가 다 만들어지면 오른쪽에 다음 단계를 늘 띄워 둔다(좁은 화면에서는 문서 위에) */
  /* 지금 화면에 글이 있는 항목 — 쓰는 중에 이 중 아직 안 끝난 항목은 옛 글(결제 전 첫 항목 · 바꾸기 전 글)이라 흐리게 '다시 쓰는 중' */
  const writtenKeys = new Set<string>(props.grouped.flatMap(([, list]) => list).filter(section => !!(section.html?.trim() || section.markdown?.trim())).map(section => section.key));
  const redoKeys = new Set((props.writing?.sections ?? []).filter(section => !section.done && writtenKeys.has(section.key)).map(section => section.key));
  const showNext = !isSample && !!planId && (!!props.completionKey || !!props.allWritten) && !props.writing;
  /* 작성 중 새 항목이 지금 보고 있지 않은 장에 써지면 알려 주고 누르면 그 장으로 간다 — 예전엔 장 번호만 바뀌어 새로고침해야 하는 줄 알았다 */
  const [arrival, setArrival] = useState<{ index: number; title: string; id: string } | null>(null);
  /*
   * 따라 읽기 — 작성 중 새 항목이 써지면 그 항목으로 부드럽게 옮겨 보여 준다(대표 요청 2026-10-24: 오른쪽에 내용이 붙어도 그대로 있었다).
   * 다만 사람이 직접 문서를 내리거나 누른 지 8초 안이면 읽는 자리를 빼앗지 않고 예전처럼 '새 항목이 써졌어요' 알림만 띄운다.
   */
  const lastReadAt = useRef(0);
  /* 마지막 장은 '작성 중'이 꺼지는 순간에 함께 도착하기도 한다 — 방금까지 쓰고 있었으면 그 장도 따라간다 */
  const wasWriting = useRef(false);
  if (props.writing) wasWriting.current = true;
  useEffect(() => {
    // 읽는 중 감지는 실제로 내려가는 상자(작업실 칸)에 건다 — 목차·여백·스크롤바·키보드로 내려도 읽는 중이다
    const node = scroller();
    if (!node) return;
    const mark = () => { lastReadAt.current = Date.now(); };
    const events = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const name of events) node.addEventListener(name, mark, { passive: true });
    // 바깥 칸이 내려가도 숫자 고치기 말풍선을 닫는다(본문 onScroll 은 작업실에서는 오지 않는다)
    const closePick = () => setFactPick(null);
    node.addEventListener("scroll", closePick, { passive: true });
    return () => { for (const name of events) node.removeEventListener(name, mark); node.removeEventListener("scroll", closePick); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!props.freshKeys?.size || continuous || summaryMode || editing || factMode) return;
    const follow = (!!props.writing || wasWriting.current) && Date.now() - lastReadAt.current > 8000;
    if (!props.writing) wasWriting.current = false;
    const keys = [...props.freshKeys];
    for (const key of keys.reverse()) {
      const index = grouped.findIndex(([, list]) => list.some(section => section.key === key));
      if (index < 0) continue;
      const section = grouped[index][1].find(item => item.key === key)!;
      const id = `sec-${key.replace("/", "-")}`;
      if (follow) {
        setArrival(null);
        if (index !== chapter) setChapter(index);
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        /*
         * 새 장이 진행 카드 가까이(칸 높이 안)면 카드 맨 위로 — 장 머리로 가면 카드 제목이 칸 위 얇은 줄 밑에 반쯤 가렸다(PC 점검 2026-10-24).
         * 멀리 아래면 예전처럼 새 장으로(카드는 화면 위로 다 지나간다).
         */
        window.setTimeout(() => {
          const target = document.getElementById(id);
          const card = rootRef.current?.querySelector<HTMLElement>("[data-writing-card]");
          const near = !!card && !!target && target.getBoundingClientRect().top - card.getBoundingClientRect().top < (scroll.current?.clientHeight ?? window.innerHeight) * 0.6;
          (near ? card : target)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        }, 120);
        return;
      }
      if (index === chapter) continue;
      setArrival({ index, title: section.sectionTitle, id });
      return;
    }
  }, [props.freshKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  /* 작성이 끝나면 알림을 거둔다(그리기도 쓰는 중일 때만) — 다 쓴 뒤에도 '새 항목이 써졌어요'가 남아 있었다(여정 점검 2026-10-23) */
  useEffect(() => { if (!props.writing) setArrival(null); }, [props.writing]);
  const homepage = useHomepageStatus(isSample ? null : planId);
  /* ← 는 내 사업 목록으로 — 예전엔 사업 관리 문서 탭으로 가서, 거기 큰 단추('사업계획서 열기')가 다시 여기로 돌려보냈다 */
  const back = "/plan";

  /*
   * 완료 알림은 이 화면에서 쓰는 걸 지켜보다 끝났을 때만 — 다 만든 계획서를 다시 열 때마다(새 창 · 새 세션) 초록 띠가 다시 떴다(r37 점검).
   */
  const sawWriting = useRef(false);
  if (props.writing) sawWriting.current = true;
  useEffect(() => {
    if (!ready || !props.completionKey || isSample) { setCelebrate(false); return; }
    const key = `oneulstart:document-complete:${props.completionKey}`;
    if (!sawWriting.current) { announced.current = key; return; }
    if (announced.current !== key) {
      try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch {}
      announced.current = key; setCelebrate(true);
    }
  }, [ready, props.completionKey, isSample]);

  useEffect(() => {
    if (modal) dialog.current?.showModal(); else dialog.current?.close();
  }, [modal]);
  /*
   * 상세 항목이 하나도 없으면(만들기 전) 한 장 요약을 저절로 띄우지 않는다 — 계획서 탭 주소로 바로 들어오면 쉽게 보기가
   * '계획서와 준비물이 다 만들어졌어요'로 보이고 내려받기는 반응이 없었다(점검 2026-11-16). 본문 자리에 '아직 만들기 전이에요 · 만들기'를 보인다.
   */
  const notMade = !grouped.length;
  /*
   * 다 쓴 계획서를 처음 열 때 한 번만 쉽게 보기를 먼저 보인다(대표 결정 2026-11-13 — 표부터 나오면 어렵다).
   * 그 뒤로는 마지막에 보던 대로(전체 문서) — 예전에 요약이 매번 먼저 떠 불편하다는 피드백이 있었다. 주소가 특정 항목(#sec-)이면 건드리지 않는다.
   */
  // 첫걸음 — 계획서 '12주 할 일' 표의 앞 세 줄(first-steps.ts)
  const steps = useMemo(() => { for (const [, list] of grouped) for (const section of list) { const found = firstSteps(section.html); if (found.length) return found; } return []; }, [grouped]);
  const easyShown = useRef(false);
  useEffect(() => {
    /* 안 쓴 항목이 남았으면(결제 전 첫 항목만 · 건너뜀) 띄우지 않는다 — 요약이 먼저 떠서 문서 끝 '남은 항목 · 결제하기'가 가려졌다(운영 점검 2026-11-26) */
    /* 다 쓴 계획서에서만 — 작성 진행을 아직 못 받은 첫 순간(writing 이 비어 있음)에 요약이 떠서 쓰는 중에 '다 만들어졌어요'가 보였다(가짜 AI 점검 2026-11-29) */
    if (easyShown.current || !ready || !grouped.length || !props.allWritten || props.writing || !props.summary?.easy || isSample || !planId || props.lockedOutline || props.missing?.length) return;
    easyShown.current = true;
    try {
      const key = `easy-view-seen:${planId}`;
      if (localStorage.getItem(key) || location.hash.startsWith("#sec-")) return;
      localStorage.setItem(key, "1"); setSummaryMode(true);
    } catch { /* 저장소를 못 쓰면 지금처럼 전체 문서로 둔다 */ }
  }, [ready, grouped.length, props.summary, props.writing, isSample, planId, props.lockedOutline, props.missing?.length]);
  /*
   * 작업실 안에서는 이 칸으로 오는 링크마다(이동 번호 paneNav) 주소의 #sec- 를 다시 읽어 그 장을 열고 옮긴다 — 칸이 이미 보여도.
   * 같은 번호로는 한 번만(칸을 오갈 때마다 끌려가지 않게). 요약·이어 읽기 중이었으면 그 장 보기로 돌아온다.
   */
  const handledHash = useRef<number | null>(null);
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    /* '#doc-top' — 대화 칸의 '계획서 보기' · 작성이 끝난 순간: 1장 맨 위로(r37 점검: 보던 장 중간에 머물렀다) */
    const top = hash === DOC_TOP_HASH;
    const index = top ? (grouped.length ? 0 : -1) : grouped.findIndex(([, list]) => list.some(s => `sec-${s.key.replace("/", "-")}` === hash));
    if (index < 0) return;
    if (pane) {
      if (!paneActive || handledHash.current === paneNav) return;
      handledHash.current = paneNav;
      setContinuous(false); setSummaryMode(false);
    }
    setChapter(index);
    if (top) { scroller()?.scrollTo({ top: 0, behavior: "instant" }); return; }
    const timer = setTimeout(() => document.getElementById(hash)?.scrollIntoView({ block: "start" }), 150);
    return () => clearTimeout(timer);
  }, [grouped.length, paneActive, paneNav]); // eslint-disable-line react-hooks/exhaustive-deps

  function readAll() { setContinuous(true); setSummaryMode(false); setModal(null); scroller()?.scrollTo({ top: 0 }); }
  /* PC에서는 목차가 왼쪽 메뉴의 이 사업 아래에 붙는다(내 사업 → 사업 → 사업계획서 → 장) */
  /* 작업실 안에는 왼쪽 메뉴가 없다 — 목차를 머리줄로 넘기지 않고 문서 옆에 그린다 */
  const documentToc = planId && !isSample && !pane && grouped.length > 0 ? {
    planId, chapters: grouped.map(([name]) => name), current: continuous && !summaryMode ? "all" as const : chapter,
    onSelect: (index: number | "all") => index === "all" ? readAll() : selectChapter(index),
  } : undefined;
  function selectChapter(index: number) {
    /* 완료 알림은 다른 장으로 넘어가면 닫는다 — 장마다 위에 붙어 읽을 자리를 가렸다 */
    setChapter(index); setContinuous(false); setSummaryMode(false); setModal(null); setCelebrate(false);
    scroller()?.scrollTo({ top: 0, behavior: "instant" });
  }

  const toc = () => <nav className={styles.toc} aria-label="문서 목차">
    {grouped.map(([name], index) => <button key={name} aria-current={!summaryMode && !continuous && chapter === index ? "page" : undefined} onClick={() => selectChapter(index)}><span>{String(index + 1).padStart(2, "0")}</span><strong>{name}</strong></button>)}
    <button className={styles.continuous} aria-current={continuous && !summaryMode ? "page" : undefined} onClick={readAll}>전체 이어 읽기</button>
  </nav>;

  /* 고친 내용이 아직 계획서에 반영되지 않았는지 — 예전엔 '계획서에 반영하기'가 화면 위 카드에만 있어 아래 '수정 마치기'로 그냥 끝내기 쉬웠다 */
  const factsUnapplied = factMode && facts.snapshot?.documentStatus === "stale";
  /* 이번에 직접 고친 사실이 있을 때만 '반영하지 않고 마칠까요?'를 묻는다 — 대화로 고친 뒤 열기만 하고 닫아도 물었다(r37 점검) */
  const [factSavedHere, setFactSavedHere] = useState(false);
  useEffect(() => { if (!factMode) setFactSavedHere(false); }, [factMode]);
  /*
   * 한 장 요약은 읽기 전용 요약이라 수정 단추를 두지 않는다.
   * 고치기 단추 이름은 둘뿐 — '대화로 고치기' · '직접 고치기'(여정 점검 2026-10-23: 같은 일을 하는 단추 이름이 네 가지로 섞여 있었다).
   * 작업실 안에서는 '대화로 고치기'가 장 머리·도구 줄에 따로 있어 이 단추는 바로 직접 고치기를 연다. 예전 화면만 고르는 창(대화로 · 직접)을 연다.
   */
  const chooseEdit = EDIT_CHAT && !!coachHref && !pane;
  const editButton = (size: AppButtonSize = "default") => summaryMode ? null : <AppButton variant="secondary" size={size} className={styles.secondary} disabled={!grouped.length || (factEditable && !!props.writing)} onClick={() => { if (factEditable) { /* 고를 방법이 하나뿐이면(채팅 수정 꺼짐) 창 없이 바로 문장 고치기로(대표 요청 2026-10-15) */ if (chooseEdit) setModal("edit"); else setFactMode(true); return; } setEditing(!editing); }}>{editing ? "수정 마치기" : factEditable && chooseEdit ? "고치기" : "직접 고치기"}</AppButton>;
  /*
   * 3단계(작업실 안): 장마다 '대화로 고치기' — 대화 칸 입력창을 그 장 고치기로 연다(nav.composeInChat).
   * 고치기는 대화 칸의 기존 채팅 수정(바꿀 사실 카드 → 바꾸기/그대로 두기)이 맡는다 — 계획서 칸은 plan-section 처리기를 등록하지 않는다.
   * 채팅 수정이 꺼져 있거나(EDIT_CHAT) 작업실 밖·예시·작성 중이면 단추가 없다. '직접 고치기'는 예전 수정하기(사실 고치기 · 본문 고치기)와 같다.
   */
  const chatEdit = EDIT_CHAT && factEditable && !!nav?.composeInChat && !props.writing;
  const askChatEdit = (index: number) => {
    const entry = grouped[index];
    if (!entry || !nav?.composeInChat) return;
    nav.composeInChat(planChapterComposeRequest(index + 1, entry[0], entry[1].map(section => section.key)));
  };
  const directEdit = () => { if (factEditable) { setSummaryMode(false); setFactMode(true); } else setEditing(true); };
  const directEditable = !(factEditable && props.writing);
  /* 작업실은 장 머리에 '대화로 고치기'만 — '직접 고치기'는 PC 칸 위 얇은 줄 · ⋯ 메뉴, 휴대폰 페이지 알약 메뉴에 하나(plan-edit) */
  const directInChapter = directEditable && !studioHeader;
  const chapterActions = (index: number, name: string) => !pane || isSample || !planId || factMode || editing || !(chatEdit || directInChapter) ? undefined : <>
    {chatEdit && <AppButton type="button" variant="text" size="small" className={`${styles.chapterAction} ${styles.chapterChatAction}`} aria-label={`${index + 1}장 ${name} — 대화로 고치기`} onClick={() => askChatEdit(index)}><MessageSquare size={14} aria-hidden="true" />대화로 고치기</AppButton>}
    {directInChapter && <AppButton type="button" variant="text" size="small" className={styles.chapterAction} aria-label={`${index + 1}장 ${name} — 직접 고치기`} onClick={directEdit}><PenLine size={14} aria-hidden="true" />직접 고치기</AppButton>}
  </>;
  /*
   * 휴대폰 작업실: 아래 단추 줄에 '내려받기'를 둔다 — 위 막대 도구(toolbarTools)가 내려받기를 맡으면 문서 머리 칩이 빠지는데,
   * 휴대폰에서는 그 도구가 '사업계획서 ⌄' 메뉴 안에만 있어 결제한 사람이 파일 받는 길을 찾기 어려웠다(흐름 점검 2026-11-26).
   * 결제 전(locked)에는 문서 끝 '남은 항목'의 '전체 받기'가 그 자리라 두지 않는다. PC 는 이 줄 자체가 없다(.actions 901px 이상 숨김).
   */
  const barDownload = grouped.length > 0 && !!nav?.toolbarTools && !props.locked && !props.accessPending && !props.writing && !summaryMode;
  const actionButtons = (size: AppButtonSize = "default") => factMode ? <>
    <AppButton variant="secondary" size={size} className={styles.secondary} onClick={async () => {
      if (factsUnapplied && factSavedHere && !await askConfirm({ message: "고친 내용을 아직 계획서에 반영하지 않았어요. 반영하지 않고 마칠까요?", confirmLabel: "그냥 마치기", cancelLabel: "계속 고치기" })) return;
      setFactMode(false); setFactPick(null);
    }}>수정 마치기</AppButton>
    {/* 반영 단추는 여기 하나뿐 — 노란 카드에도 있어 두 번 보였다(대표 결정 r39). 바로 다시 쓸까요? 확인창을 연다 */}
    {factsUnapplied && facts.snapshot && (props.lockedOutline ? <AppButton type="button" variant="primary" size={size} className={styles.primary} onClick={props.lockedOutline.onPay}>결제하기 →</AppButton> : <RewriteConfirm snapshot={facts.snapshot} disabled={facts.busy} label="계획서에 반영하기" size={size} className={styles.primary} onConfirm={() => void reflectFacts()} />)}
  </> : isSample ? null /* 예시에는 단추 없음 — 내 사업 시작은 대화 칸·첫 화면에 있어 여기서는 헷갈리기만 했다(2026-11-10 사장님) */ : <>
    {/* 한 장 요약은 읽기 전용 요약이라 수정 단추를 두지 않는다 · 내려받기는 문서 위 '작성 완료' 옆으로 옮겼다(대표 요청 2026-10-17) */}
    {barDownload && <AppButton type="button" variant="secondary" size={size} className={`${styles.secondary} ${styles.barDownload}`} onClick={() => setModal("download")}><Download size={16} aria-hidden="true" />내려받기</AppButton>}
    {editButton(size)}
    {showNext && planId && <NextStepButton planId={planId} homepage={homepage} size={size} />}
  </>;
  const hasActions = factMode || (!isSample && (!summaryMode || Boolean(showNext && planId)));
  const singleAction = !factMode && !(!summaryMode && showNext && planId);
  /*
   * 작업실 안(머리줄이 있는 작업실) — '다음 단계'와 '내려받기'는 작업실 머리줄 오른쪽으로 올린다(넓은 화면).
   * 문서 위 도구 줄에는 보기 바꾸기(상세/한 장 요약)·장 번호·수정하기만 남긴다. 좁은 화면은 머리줄이 좁아
   * 예전처럼 칸 아래 단추 줄(수정하기 · 다음 단계)과 문서 머리의 내려받기를 쓴다.
   */
  const toolbarButtons = studioHeader && !factMode && !isSample ? editButton("small") : actionButtons("small");
  const toolbarHas = studioHeader && !factMode && !isSample ? !summaryMode : hasActions;
  /* 내려받기는 문서 머리의 칩과 같은 기준 — 상세 항목이 하나라도 있을 때 */
  const canDownloadDoc = grouped.length > 0;
  const headerNext = showNext && !!planId && !factMode;
  const studioActions = useMemo(() => {
    /* 내려받기는 위 막대(lovable 구조 2단계)가 그리면(toolbarTools) 머리줄에 또 올리지 않는다 — 기능은 아래 명령(plan-download)으로 같다 */
    const headerDownload = canDownloadDoc && !nav?.toolbarTools;
    if (!studioHeader || isSample || (!headerDownload && !headerNext)) return null;
    return <div className={`${paneHeader.group} ${paneHeader.wideOnly}`} onClickCapture={paneLinkCapture(nav, planId)}>
      {headerDownload && <AppButton variant="secondary" size="small" className={paneHeader.btn} aria-label="내려받기" onClick={() => setModal("download")}><Download size={15} aria-hidden="true" /><span className={paneHeader.label}>내려받기</span></AppButton>}
      {headerNext && planId && <NextStepButton planId={planId} homepage={homepage} header />}
    </div>;
  }, [studioHeader, isSample, canDownloadDoc, headerNext, planId, homepage, nav]);
  useStudioHeaderActions(studioActions);

  /*
   * PC 새 화면: 머리줄 가운데 알약 '1장 사업 개요 1 / 5 ⌄' — 누르면 장 목록 · 전체 이어 읽기. 작업실이 가운데 자리를 주지 않으면(setHeaderCenter 없음)
   * 칸 위 얇은 줄 안에 같은 알약을 그린다.
   */
  const chapterNames = grouped.map(([name]) => name);
  const chapterKey = chapterNames.join("\n");
  const pickerCurrent = summaryMode ? "summary" as const : continuous ? "all" as const : chapter;
  const picker = useMemo(() => !studioPc || !ready || !chapterNames.length ? null
    : <ChapterPicker chapters={chapterNames} current={pickerCurrent} onSelect={pick => pick === "all" ? readAll() : selectChapter(pick)} />,
  [studioPc, ready, chapterKey, pickerCurrent]); // eslint-disable-line react-hooks/exhaustive-deps
  const centerInHeader = !!nav?.setHeaderCenter && (nav.headerCenterFor?.("plan") ?? true);
  useStudioHeaderCenter(centerInHeader ? picker : null);
  /*
   * 위 막대 · 아래 막대(lovable 구조 2단계)의 도구 — 내려받기 창 열기 · 한 장 요약(다시 누르면 상세 계획서). 문서가 준비된 뒤에 받는다.
   * 예전 단추(문서 머리 칩 · 보기 바꾸기)와 같은 동작이다.
   */
  useStudioCommand("plan-download", () => setModal("download"), !!pane && ready && grouped.length > 0);
  useStudioCommand("plan-summary", () => {
    if (!props.summary && !grouped.length) return;
    const next = props.summary ? !summaryMode : false;
    setSummaryMode(next); setEditing(false); setContinuous(false); setModal(null);
    scroller()?.scrollTo({ top: 0 });
  }, !!pane && ready);
  /* 휴대폰 작업실 머리 오른쪽의 보기 전환(쉽게 보기 · 전체 문서)에 지금 보기를 알린다 — 이 줄(목차 · 보기 전환)은 휴대폰 작업실에서 숨긴다 */
  const canSwitchView = !!pane && ready && !!props.summary && grouped.length > 0;
  useEffect(() => { publishPlanView(canSwitchView ? summaryMode ? "easy" : "work" : null); }, [canSwitchView, summaryMode]);
  useEffect(() => () => publishPlanView(null), []);
  /* 휴대폰 작업실은 위 줄을 숨겨(아래 data-bar-hidden) 목차를 머리의 페이지 이름 알약 메뉴에서 연다 */
  useStudioCommand("plan-toc", () => setModal("toc"), !!pane && ready && grouped.length > 0);
  /* 5단계 — 위 막대 ⋯ 메뉴의 '사업계획서 직접 고치기'(칸 위 얇은 줄의 단추와 같다) */
  useStudioCommand("plan-edit", () => { if (!grouped.length || (factEditable && props.writing)) return; directEdit(); }, !!pane && ready && grouped.length > 0);

  /*
   * 대화로 고치는 중 미리보기(PC 새 화면) — 대화 칸의 '이렇게 바꿀게요' 카드가 열려 있으면 본문에서 바뀔 글에 ~~지금~~ 바꿀 값을 겹쳐 보여 준다.
   * 대화 칸이 제안을 만들었다는 신호가 따로 없어, 이 칸 밖(대화 칸)에서 보내기·누르기가 있은 뒤 1분 동안과 제안이 열려 있는 동안만
   * 4초마다 사업 정보를 다시 읽는다(읽기만 — AI 호출 없음). 바꾸기·취소하면 다음 읽기에서 사라지고, 바꾸기는 칸 새로 읽기(refresh)로 본문도 맞춘다.
   */
  const paneRefresh = pane?.refresh ?? 0;
  const previewOn = EDIT_CHAT && studioPc && factEditable && ready && !props.writing;
  const rootRef = useRef<HTMLElement>(null);
  const factsRef = useRef(facts);
  factsRef.current = facts;
  const chatPokeAt = useRef(0);
  useEffect(() => {
    if (!previewOn) return;
    void factsRef.current.load(true);
    const poke = (event: Event) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      if (event instanceof KeyboardEvent && (event.key !== "Enter" || event.isComposing || event.shiftKey)) return;
      chatPokeAt.current = Date.now();
    };
    document.addEventListener("keydown", poke, true);
    document.addEventListener("click", poke, true);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const job = factsRef.current.snapshot?.intake.job;
      const open = job?.kind === "edit" && (job.status === "queued" || job.status === "running" || (job.status === "complete" && !!job.proposal?.length && !job.proposalStatus));
      if (open || Date.now() - chatPokeAt.current < 60_000) void factsRef.current.load(true);
    }, 4000);
    return () => { document.removeEventListener("keydown", poke, true); document.removeEventListener("click", poke, true); window.clearInterval(timer); };
  }, [previewOn, paneRefresh]);
  const pendingJson = previewOn ? JSON.stringify(pendingFactChanges(facts.snapshot)) : "[]";
  /* 바뀔 글이 있는 항목 — 직접 고치는 중에도 계산해 둔다(대화 칸 카드의 장 칩). 본문 미리보기는 읽는 중일 때만 */
  const changedSections = useMemo(() => {
    const map = new Map<string, string>();
    const changes = JSON.parse(pendingJson) as ReturnType<typeof pendingFactChanges>;
    if (!changes.length) return map;
    for (const [, list] of grouped) for (const section of list) {
      const html = previewFactChanges(withTableCellLabels(restoreRangeTildes(section.html)), changes);
      if (html) map.set(section.key, html);
    }
    return map;
  }, [pendingJson, grouped]);
  const previews = useMemo(() => factMode || editing ? new Map<string, string>() : changedSections, [changedSections, factMode, editing]);
  /*
   * 대화 칸의 '이렇게 바꿀게요' 카드 아래 장 칩('1장 사업 개요 · 6장 가격 전략') — 바뀔 글을 찾은 장 이름을 작업실에 올린다(PC).
   * 그 제안(작업 id)의 것임을 같이 올려 카드가 앞 제안의 장을 잘못 보이지 않게 한다. 제안이 닫히거나 이 칸이 사라지면 내린다.
   */
  const pendingJobId = pendingJson !== "[]" ? facts.snapshot?.intake.job?.id ?? null : null;
  const changingChapters = grouped.flatMap(([name, list], index) => list.some(section => changedSections.has(section.key)) ? [`${index + 1}장 ${name}`] : []).join("\n");
  const publishChapters = nav?.setEditPreviewChapters;
  useEffect(() => {
    publishChapters?.(pendingJobId && changingChapters ? { jobId: pendingJobId, chapters: changingChapters.split("\n") } : null);
  }, [publishChapters, pendingJobId, changingChapters]);
  useEffect(() => () => publishChapters?.(null), [publishChapters]);
  /* 대화 칸 '고칠 곳 고르기'가 여는 장 목록(PC) — 장마다 '대화로 고치기'와 같은 요청. 고칠 수 없으면(작성 중 · 예시 등) 내린다 */
  const publishEditList = nav?.setEditChapterList;
  const editListKey = chatEdit && studioPc && !isSample ? grouped.map(([name, list]) => `${name}\u0000${list.map(section => section.key).join(",")}`).join("\u0001") : "";
  useEffect(() => {
    publishEditList?.(editListKey ? editListKey.split("\u0001").map((entry, index) => {
      const [name, keys] = entry.split("\u0000");
      return planChapterComposeRequest(index + 1, name, keys ? keys.split(",") : []);
    }) : null);
  }, [publishEditList, editListKey]);
  useEffect(() => () => publishEditList?.(null), [publishEditList]);

  // 본문 머리(사업명·빈 문서 안내)가 h1을 가질 때는 머리줄 '사업계획서'를 h1로 두지 않는다 — 2장부터는 사업명 머리가 접혀 머리줄이 h1이 된다
  const bodyTitle = ready && !(grouped.length && !summaryMode && !continuous && chapter > 0);
  /* 작업실 안이면 main 대신 칸 본문(div) — 작업실 루트가 페이지의 유일한 main 이다 */
  const Root = pane ? "div" : "main";
  const stripEdit = summaryMode ? null : <button type="button" className={styles.stripButton} disabled={!grouped.length || (factEditable && !!props.writing)} onClick={() => { if (factEditable) { setSummaryMode(false); setFactMode(true); return; } setEditing(!editing); }}><PenLine size={14} aria-hidden="true" />{editing ? "수정 마치기" : "직접 고치기"}</button>;
  return <Root ref={rootRef as never} className={`${frame.page} ${styles.page}`} data-embedded={pane ? "" : undefined} data-studio-pc={studioPc ? "" : undefined} data-bar-hidden={studioHeader && !wide && !factMode ? "" : undefined} onClickCapture={paneLinkCapture(nav, planId)}>
    <BusinessAppChrome title="사업계획서" backHref={back} showRail={!isSample} documentToc={documentToc} titleHeading={!bodyTitle}>
      {!ready ? <PlanLoading fill variant="compact" note="문서를 불러오고 있어요" /> : <div className={styles.layout}>
        {/* 예시 문서는 왼쪽 메뉴에 사업이 없으니 문서 옆에 목차를 그대로 둔다 — 작업실 안도 왼쪽 메뉴가 없어 같다 */}
        {(isSample || pane) && !studioPc && grouped.length > 0 && <aside className={styles.sidebar}><h2>목차</h2>{toc()}</aside>}
        <div className={styles.document}>
          {/* One toolbar: view toggle and page count on the left, actions on the right (PC). Phones keep the actions at the bottom. */}
          {/* PC 새 화면: 칸 위 얇은 줄 — 문서 이름 · 계획서 종류 왼쪽, 상세/요약 · 직접 고치기 오른쪽(고치는 중이면 그 단추들) */}
          {/* 5단계(lovable 캡처) — 읽는 중에는 이 줄을 접는다: 장 고르기는 위 막대 가운데 알약, 상세/요약 · 직접 고치기는 위 막대 묶음 · ⋯ 메뉴. 고치는 중 · 예시 · 위 막대가 없으면 그대로 */}
          {studioPc && (editing || factMode || isSample || !nav?.toolbarTools || !centerInHeader) && <div className={styles.strip}>
            <FileText size={15} aria-hidden="true" className={styles.stripIcon} />
            {/* 사업명은 머리줄에, 계획서 종류 · 항목 수는 읽는 데 필요 없어 이름만(r37 글 점검) — 예시는 머리줄 '예시 · 사업명'에 이미 있어 여기선 '사업계획서'만(대표 결정 r40) */}
            <span className={styles.stripTitle}>사업계획서</span>
            {!centerInHeader && picker}
            <span className={styles.stripSpace} />
            {/* 문서가 아직 없으면(작성 전) 보기 바꾸기 · 직접 고치기를 두지 않는다(r37 점검) */}
            {!grouped.length && !props.writing && !factMode ? null : factMode || isSample ? <div className={styles.stripActions}>{actionButtons("small")}</div> : <>
              {props.summary && <div className={styles.stripSeg} role="group" aria-label="문서 보기 방식">
                <button type="button" aria-pressed={!summaryMode} onClick={() => { setSummaryMode(false); scroller()?.scrollTo({ top: 0 }); }}>전체 문서</button>
                <button type="button" aria-pressed={summaryMode} onClick={() => { setSummaryMode(true); setEditing(false); scroller()?.scrollTo({ top: 0 }); }}>쉽게 보기</button>
              </div>}
              {stripEdit}
            </>}
          </div>}
          {/* 고치는 중이면 휴대폰도 이 줄(위에 붙어 있다)에 '수정 마치기 · 계획서에 반영하기' — 아래 단추 줄은 문서 끝에 있어 보이지 않았다(대표 결정 r39) */}
          {!studioPc && <div className={styles.readingBar} data-fact-mode={factMode || undefined}>
            <button className={styles.tocToggle} onClick={() => setModal("toc")} disabled={!grouped.length}><List size={19} aria-hidden="true" /><span className={styles.tocLabel}>{!summaryMode && !continuous && grouped[chapter] ? `${chapter + 1}장 ${grouped[chapter][0]}` : "목차"}</span><ChevronDown size={16} aria-hidden="true" /></button>
            {props.summary && <div className={styles.viewSelector} role="group" aria-label="문서 보기 방식">
              <button aria-pressed={!summaryMode} onClick={() => { setSummaryMode(false); scroller()?.scrollTo({ top: 0 }); }}>전체 문서</button>
              <button aria-pressed={summaryMode} onClick={() => { setSummaryMode(true); setEditing(false); scroller()?.scrollTo({ top: 0 }); }}>쉽게 보기</button>
            </div>}
            <span className={styles.pageCount}>{summaryMode ? props.summary ? "" : "쉽게 보기" : continuous ? "전체 이어 읽기" : grouped.length ? `${chapter + 1} / ${grouped.length}장` : "사업계획서"}</span>
            {/* '대화로 고치기'는 장 머리에만 — 도구 줄에도 있어 한 화면에 둘씩 보였다(2026-11-02 사장님) */}
            {toolbarHas && <div className={styles.toolbarActions} data-next={(showNext && !studioHeader) || undefined}>{toolbarButtons}</div>}
          </div>}
          {props.summaryError && <p className={styles.notice} role="alert">{props.summaryError}</p>}
          {!!props.missing?.length && !props.writing && !isSample && <div className={`${styles.notice} ${styles.missingNotice}`} role="status" data-missing-notice><span>‘{props.missing.join("’ · ‘")}’ 항목을 만들지 못했어요.</span>{pane ? <AppButton type="button" variant="secondary" size="small" onClick={() => sendStudioCommand("plan-retry")}><RefreshCw size={15} aria-hidden="true" />다시 만들기</AppButton> : coachHref && <AppButton variant="secondary" size="small" href={coachHref}>대화에서 다시 만들기</AppButton>}</div>}
          <div ref={node => { scroll.current = node; setScrollNode(node); }} className={styles.scroll} tabIndex={0} aria-label="사업계획서 본문" data-fact-mode={factMode || undefined} onScroll={() => setFactPick(null)}>
            {!summaryMode && !factMode && grouped.length > 0 && <div className={styles.emphasisBar}><button type="button" aria-pressed={emphasis} onClick={() => { const next = !emphasis; setEmphasis(next); try { localStorage.setItem("oneul-plan-emphasis", next ? "on" : "off"); } catch { /* 못 적어도 이번에는 바뀐다 */ } }}><Highlighter size={15} aria-hidden="true" />숫자 강조</button></div>}
            {/* 완료 알림은 본문과 함께 올라간다(예전엔 위에 고정돼 장마다 85px 를 가렸다) */}
            {celebrate && <div className={styles.completionNotice} role="status" aria-live="polite"><span className={styles.completeMark}><Check size={22} aria-hidden="true" /></span><div><strong>사업계획서 작성이 끝났어요</strong>{planId && !studioHeader && <SecondaryNext planId={planId} homepage={homepage} />}</div><button aria-label="완료 알림 닫기" onClick={() => setCelebrate(false)}><X size={18} /></button></div>}
            {notMade && props.writing ? <article className={styles.article}><DocumentReadHeading level={pane ? 2 : 1} studio={studioHeader} title={title} planType={props.planType} isSample={isSample} identity={props.identity} /><WritingStatus {...props.writing} slim={!!pane} /></article> : notMade ? <EmptyState className={styles.empty} data-pane={pane ? "" : undefined} data-not-made="" icon={FileText} heading={pane ? "h2" : "h1"} title="아직 만들기 전이에요"
              /*
               * 빈 화면은 제목과 단추만(대표 결정 2026-11-26). 단추는 '사업계획서 만들기' — 대화 칸으로 가서 그 칸의 같은 단추를 누른 것처럼
               * 바로 쓰기 시작한다(?start=1, BusinessIntake: 로그인 전이면 로그인 창, 결제 전이면 첫 항목부터). 예전 '만들기'·'대화로 가기'는
               * 대화로 데려가기만 해서 한 번 더 눌러야 했다. 대화 없이 만든 예전 사업(coachHref 없음)만 돌아가는 단추.
               */
              actions={coachHref ? <AppButton variant="primary" href={`${coachHref}&start=1`}>사업계획서 만들기<ChevronRight size={18} aria-hidden="true" /></AppButton> : <AppButton variant={pane ? "primary" : "secondary"} href={back}>{pane ? "대화로 가기" : "사업안으로 돌아가기"}</AppButton>} /> : <article className={styles.article}>
              {/* 사업명·설명 머리 묶음은 맨 앞(1장·전체 이어 읽기·한 장 요약)에서만 — 장마다 되풀이돼 휴대폰에서 읽을 칸이 좁았다. 다른 장에서는 작성 완료·내려받기 칩만 */}
              <DocumentReadHeading level={pane ? 2 : 1} studio={studioHeader} pc={studioPc} title={title} planType={props.planType} isSample={isSample} completed={!!props.completionKey} identity={props.identity} onDownload={grouped.length && !nav?.toolbarTools ? () => setModal("download") : undefined} compact={!summaryMode && !continuous && chapter > 0} />
                            {props.writing && !pane && <WritingStatus {...props.writing} />}
                            {props.writing?.sections?.length && pane && !summaryMode && !factMode ? <WritingMap sections={props.writing.sections} written={writtenKeys} onJump={key => document.getElementById(`sec-${key.replace("/", "-")}`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })} /> : null}
                            {props.writing && arrival && arrival.index !== chapter && !continuous && <button type="button" className={styles.arrival} onClick={() => { setChapter(arrival.index); const id = arrival.id; setArrival(null); requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })); }}>새 항목이 써졌어요 · <b>{arrival.title}</b> 보기<ChevronRight size={18} aria-hidden="true" /></button>}
              {factMode && <FactCard edit={facts} onPick={(id, rect) => setFactPick({ id, rect })} onRetry={retryReflect} />}
              {props.notice && !props.writing && !factMode && <div className={`${styles.notice} ${styles.noticeRow}`} role="status"><span>{props.notice}</span>{factEditable && facts.snapshot?.documentStatus === "stale"
                /* 반영 단추는 바로 '다시 쓸까요?' 확인창을 연다 — 예전엔 고치기 화면만 열려 같은 단추를 또 찾아 눌러야 했다 */
                ? props.lockedOutline ? <AppButton type="button" variant="primary" size="small" className={styles.noticeAction} onClick={props.lockedOutline.onPay}>결제하기 →</AppButton>
                : <RewriteConfirm snapshot={facts.snapshot} disabled={facts.busy} label="계획서에 반영하기" size="small" className={styles.noticeAction} onConfirm={() => void reflectFacts()} />
                : factEditable ? <AppButton type="button" variant="primary" size="small" className={styles.noticeAction} onClick={() => { setSummaryMode(false); setFactMode(true); }}>직접 고치기</AppButton> : coachHref && <AppButton variant="primary" size="small" className={styles.noticeAction} href={coachHref}>대화로 고치기</AppButton>}{facts.error && <span className={styles.factError} role="alert">{facts.error.message} {facts.error.href && <Link href={facts.error.href}>{facts.error.label}</Link>}{facts.error.retry && <AppButton type="button" variant="secondary" size="small" className={styles.factRetry} disabled={facts.busy} onClick={retryReflect}><RefreshCw size={15} aria-hidden="true" />다시 시도</AppButton>}</span>}</div>}
              {summaryMode && props.summary ? props.summary.easy
                ? <><EasyView easy={props.summary.easy} chapters={grouped.map(([name]) => name)} steps={steps} planId={planId} remaining={props.writing ? Math.max(0, props.writing.total - props.writing.done) : props.lockedOutline?.count ?? props.missing?.length ?? 0} writing={!!props.writing} onDownload={canDownloadDoc && !isSample ? () => setModal("download") : undefined} /><details className={styles.summaryMore}><summary>자세한 요약</summary><ExecutiveSummaryView summary={props.summary} /></details></>
                : <ExecutiveSummaryView summary={props.summary} /> : grouped.map(([name, list], index) => (continuous || chapter === index) && <div key={name} className={styles.chapter} data-changing={(studioPc && list.some(section => previews.has(section.key))) || undefined}>
                <DocumentChapterHeading number={index + 1} title={name} pc={studioPc} lead={studioPc && index === 0 ? props.identity : undefined}
                  actions={studioPc && list.some(section => previews.has(section.key)) ? <><StatusBadge tone="info">대화로 고치는 중</StatusBadge>{chapterActions(index, name)}</> : chapterActions(index, name)} />
                {/* 전체 문서 돈 장 머리 — 표를 읽기 전에 이 계획의 좋은 점을 계산 값으로 먼저 보인다(대표 결정 2026-11-13) */}
                {props.summary?.easy && !isSample && !factMode && /재무|돈/.test(name) && <GoodPoints easy={props.summary.easy} />}
                {index === 0 && !!props.overview?.length && <table className={styles.overview}><caption>일반 현황</caption><tbody>{props.overview.map(field => <tr key={field.label}><th scope="row">{field.label}</th><td>{field.value}</td></tr>)}</tbody></table>}
                {list.map(section => <section className={styles.section} key={section.key} id={`sec-${section.key.replace("/", "-")}`} data-redo={redoKeys.has(section.key) || undefined}>
                  <DocumentSectionHeading number={props.numbering.get(section.key)?.num} title={section.sectionTitle} />
                  {redoKeys.has(section.key) && <p className={styles.redoTag} role="status">바뀐 내용으로 다시 쓰는 중이에요</p>}
                  <div className={styles.body} data-fresh={props.freshKeys?.has(section.key) || undefined}>{factMode
                    ? <div className={`tiptap ${styles.factBody}`} onClick={event => pickFact(event.target)} onKeyDown={event => { if (event.key === "Enter") pickFact(event.target); }} dangerouslySetInnerHTML={{ __html: withBodyHeadingLevels(highlightFacts(withTableCellLabels(restoreRangeTildes(section.html)), facts.facts)) }} />
                    /* 대화로 고치는 중 미리보기 — 바뀔 글이 있는 항목만 읽기 화면과 같은 모양의 고정 글로 그린다(편집기는 <s>·<ins> 를 지운다) */
                    : previews.has(section.key) ? <div className={editorStyles.wrap}><div><div className={`tiptap ProseMirror ${editorStyles.surface} ${styles.changePreview}`} contentEditable={false} dangerouslySetInnerHTML={{ __html: withBodyHeadingLevels(previews.get(section.key)!) }} /></div></div>
                    : <InlineDocEditor html={section.html} readOnly={isSample || !editing} status={props.editStates[section.key]?.status ?? "idle"} onDraft={html => props.onDraft(section.key, html)} onChange={html => onSave(section.key, html)} />}</div>
                  {!isSample && <div className={styles.saveState}>
                    {props.editStates[section.key]?.status === "failed" ? <><p role="alert">{props.editStates[section.key].message}</p><button onClick={() => props.onRetrySave(section.key)}><RefreshCw size={15} />다시 저장</button><button onClick={() => props.onDiscardDraft(section.key)}>서버 내용 불러오기</button></> : !editing && props.editStates[section.key] && <span role="status">{props.editStates[section.key].status === "saving" ? "저장 중…" : "저장됨"}</span>}
                    {editing && props.restoreKeys.includes(section.key) && !["saving", "failed"].includes(props.editStates[section.key]?.status ?? "") && <button onClick={() => props.onRestore(section.key)}><RotateCcw size={15} />직전 내용으로 되돌리기</button>}
                  </div>}
                  {/* 고치는 중에는 항목마다 붙는 '이전 조건으로 작성됨' 검토 묶음을 숨긴다 — 반영하기 전부터 문서 열 곳에 같은 상자가 붙어 어지러웠다 */}
                  {!factMode && !isSample && planId && props.reviewSource?.sections[section.key] && props.onReviewed && <DocumentSourceReview key={`${section.key}:${props.reviewSource.revision}:${props.reviewSource.sections[section.key]}`} planId={planId} sectionKey={section.key} source={props.reviewSource} disabled={editing || ["saving", "failed"].includes(props.editStates[section.key]?.status ?? "")} onReviewed={props.onReviewed} />}
                </section>)}
              </div>)}
              {props.lockedOutline && !props.writing && !factMode && <section className={styles.lockedOutline} aria-labelledby="locked-outline-title" data-locked-outline>
                {/* 잠긴 목차가 아니라 '무엇을 받는지' 카드로(대표 지적 2026-11-27: 이름만 있어 없어 보였다) — 장마다 얻는 것 한 줄 + 흐린 본문 줄 + 항목 이름. 숫자는 지어내지 않는다 */}
                <h2 id="locked-outline-title">나머지 {props.lockedOutline.chapters.length}개 장 · {props.lockedOutline.count}개 항목</h2>
                <p>결제하면 지금 사업 내용으로 이어서 써요.</p>
                <ol className={styles.lockedGrid}>{props.lockedOutline.chapters.map(chapter => <li key={chapter.name} className={styles.lockedCard}>
                  <span className={styles.lockedCardHead}><Lock size={14} aria-hidden="true" />{chapter.number}장 {chapter.name}</span>
                  <strong className={styles.lockedGain}>{chapterGain(chapter)}</strong>
                  <span className={styles.lockedLines} aria-hidden="true"><i /><i /><i /></span>
                  <small>{chapter.items.join(" · ")}</small>
                </li>)}</ol>
                <div className={styles.lockedFoot}>
                  <span className={styles.lockedFormats} aria-label={`받는 파일: PDF, Word${PPT_GENERATION_VERIFIED ? ", PPT" : ""}`}><span><FileText size={14} aria-hidden="true" />PDF</span><span><FileText size={14} aria-hidden="true" />Word</span>{PPT_GENERATION_VERIFIED && <span><Presentation size={14} aria-hidden="true" />PPT</span>}</span>
                  {/* PC 작업실만 여기 단추 — 휴대폰 · 좁은 화면은 아래 고정 단추가 맡는다(두 번 보이지 않게) */}
                  {studioPc && <AppButton type="button" variant="primary" className={styles.lockedOutlinePay} onClick={props.lockedOutline.onPay}>결제하기 →</AppButton>}
                </div>
              </section>}
              {!summaryMode && !continuous && !studioPc && <nav className={styles.paging} aria-label="문서 장 이동"><button disabled={chapter === 0} onClick={() => selectChapter(chapter - 1)}><ChevronLeft size={18} />이전 장</button><button disabled={chapter === grouped.length - 1} onClick={() => selectChapter(chapter + 1)}>다음 장<ChevronRight size={18} /></button></nav>}
              {/* 휴대폰 · 좁은 화면: 결제 단추를 화면 아래에 늘 붙여 둔다 — 카드를 끝까지 내려야 단추가 나왔다(대표 지적 2026-11-27, 결제 화면 아래 줄과 같은 방식) */}
              {props.lockedOutline && !props.writing && !factMode && !studioPc && <div className={styles.stickyPay} data-sticky-pay>
                <AppButton type="button" variant="primary" className={styles.stickyPayButton} onClick={props.lockedOutline.onPay}>결제하기 →</AppButton>
              </div>}
              {props.writing && pane && !summaryMode && !factMode && <WritingStatus {...props.writing} slim />}
                          </article>}
          </div>
          {/* PC 새 화면: 아래 가운데 떠 있는 장 넘기기 — '‹ 1장 / 5장 2장 고객과 시장 ›' */}
          {studioPc && ready && !summaryMode && !continuous && grouped.length > 1 && <nav className={styles.pager} aria-label="문서 장 이동">
            <button type="button" className={styles.pagerIcon} aria-label="이전 장" disabled={chapter === 0} onClick={() => selectChapter(chapter - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            {chapter < grouped.length - 1
              ? <button type="button" className={styles.pagerNext} onClick={() => selectChapter(chapter + 1)} aria-label={`다음 장: ${chapter + 2}장 ${grouped[chapter + 1][0]}`}><span>{chapter + 2}장 {grouped[chapter + 1][0]}</span><ChevronRight size={16} aria-hidden="true" /></button>
              : <button type="button" className={styles.pagerNext} onClick={readAll}><span>전체 이어 읽기</span></button>}
          </nav>}
          {hasActions && !notMade && <footer className={styles.actions} data-download={barDownload && !factMode || undefined} data-next={showNext || undefined} data-single={singleAction || undefined} data-fact-mode={factMode || undefined}>{actionButtons()}</footer>}
        </div>
      </div>}
    </BusinessAppChrome>
    <dialog ref={dialog} className={styles.dialog} onCancel={() => setModal(null)} onClose={() => setModal(null)} onClick={event => { if (event.target === event.currentTarget) { const r = event.currentTarget.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) setModal(null); } }} aria-labelledby="document-dialog-title">
      <header className={styles.dialogHeader}><h2 id="document-dialog-title">{modal === "toc" ? "어디부터 볼까요?" : modal === "edit" ? "어떻게 고칠까요?" : summaryDownload && !isSample ? "한 장 요약 내려받기" : "계획서 내려받기"}</h2><button aria-label="닫기" onClick={() => setModal(null)}><X size={22} /></button></header>
      {modal === "edit" ? <div className={styles.editChoices}>
        {EDIT_CHAT && coachHref && <Link href={`${coachHref}&edit=chat`} onClick={() => setModal(null)}><strong>대화로 고치기</strong><small>“가격을 올려줘”처럼 말하기</small></Link>}
        <button onClick={() => { setModal(null); setSummaryMode(false); setFactMode(true); }}><strong>직접 고치기</strong><small>숫자·사실을 눌러 바꾸기</small></button>
      </div> : modal === "toc" ? toc() : <div className={styles.downloads}>
        {props.locked && <p className={styles.notice}>파일 내려받기는 결제 후 이용할 수 있어요. 형식을 선택하면 결제로 이어져요.</p>}
        {props.accessError ? <div className={styles.notice} role="alert">이용 권한을 확인하지 못했어요. <button className={styles.help} onClick={props.onRetryAccess}>다시 확인</button></div> : props.accessPending && <p role="status">이용 권한을 확인하고 있어요.</p>}
        {([{ format: "pdf", name: "PDF", description: "인쇄하거나 공유할 때", Icon: FileDown }, { format: "docx", name: "Word", description: "문서를 직접 고쳐 쓸 때", Icon: FileText }, { format: "pptx", name: props.deckLabel || "발표자료 PPT", description: "계획서를 발표자료로 만들 때", Icon: Presentation }] as const)
          /* PPT 는 제공 준비 중이거나 결제 전이면 줄 자체를 두지 않는다 — 결제 전 사람에게 꺼진 'PPT 상태 다시 확인'이 보였다(운영 2026-11-29) */
          .filter(({ format }) => format !== "pptx" || (PPT_GENERATION_VERIFIED && !summaryDownload && !props.locked)).map(({ format, name, description, Icon }) => <button key={format} disabled={props.exporting !== null || props.accessPending || !props.canDownload(format, summaryDownload ? "summary" : "detailed")} onClick={() => void download(format)}><Icon size={24} /><span><strong>{props.exporting === format ? "파일을 준비하고 있어요…" : name}</strong>{props.exporting === format ? <><small role="status">10~15초쯤 걸려요 · 이 화면에 그대로 계세요</small><progress aria-label="파일 준비 중" /></> : format === "pptx" && props.deckStatus ? <small role="status" aria-live="polite">{props.deckStatus}</small> : <small>{description}</small>}</span><ChevronRight size={20} /></button>)}
        {Object.values(props.editStates).some(state => state.status !== "saved") && <p role="status">저장이 끝난 뒤 파일을 받을 수 있어요. 저장에 실패한 항목은 본문에서 확인해 주세요.</p>}
        {props.error && <p role="alert">{props.error}</p>}
      </div>}
    </dialog>
  {toast && <p className={styles.toast} role="status" aria-live="polite">{toast}</p>}
  {factMode && factPick && <FactPopover key={factPick.id} edit={facts} questionId={factPick.id} anchor={factPick.rect} onClose={() => setFactPick(null)} onSaved={() => { setFactPick(null); setFactSavedHere(true); props.onFactsSaved?.(); }} />}
  {zoomTable && <dialog ref={zoomDialog} className={styles.tableZoom} aria-label="표 크게 보기" onClose={() => setZoomTable(null)}
    onPointerDown={event => { zoomPressOnBackdrop.current = event.target === zoomDialog.current; }}
    onClick={event => { if (zoomPressOnBackdrop.current && event.target === zoomDialog.current) zoomDialog.current?.close(); zoomPressOnBackdrop.current = false; }}>
      <header><strong>표 보기</strong>
        <div className={styles.tableZoomModes} role="group" aria-label="표 크기">
          <button type="button" aria-pressed={zoomFit} onClick={() => setZoomFit(true)}>화면에 맞추기</button>
          <button type="button" aria-pressed={!zoomFit} onClick={() => setZoomFit(false)}>크게 보기</button>
        </div>
        <button type="button" className={styles.tableZoomClose} onClick={() => zoomDialog.current?.close()} aria-label="닫기"><X size={22} /></button></header>
      {/* 이 화면에 이미 그려진 문서의 표를 그대로 옮긴다 */}
      <div ref={zoomBody} className={styles.tableZoomBody}><div className={styles.tableZoomSheet} style={{ zoom: zoomFit ? zoomScale : 1 }} dangerouslySetInnerHTML={{ __html: zoomTable }} /></div>
    </dialog>}
    </Root>;
}
