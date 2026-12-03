"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readLaunch, launchSteps, launchStatus, LAUNCH_KEY, quoteAmount, quoteTotals, useOperatingWorkflow, type LaunchState, type LaunchStep } from "../../../lib/plan-builder/business-launch";
import { readCoach } from "../../../lib/plan-builder/coach";
import { businessChatHref } from "../../../lib/plan-builder/business-hub";
import { homepageHref, journeyNext } from "../../../lib/plan-builder/journey";
import { isSamplePlan, loadState, pushToServer, saveAnswers, setActivePlan, type Plan } from "../../../lib/plan-builder/plan-store";
import { newChatHref } from "../../../lib/plan-builder/studio";
import { agentBoardHref, agentTaskHref, launchStepRecipe } from "../../../lib/agent/links";
import styles from "./LaunchWorkspace.module.css";
import { wonLabel } from "../../../lib/plan-builder/intake-options";
import MarketingKitPanel from "./MarketingKit";
import { useStudioCommand, useStudioDirty, useStudioHeaderActions, useStudioNav, useStudioPane } from "../studio/StudioContext";
import { useHomepageStatus } from "../use-homepage";
import paneHeader from "./PaneHeaderActions.module.css";
import { Calculator, Check, ChevronLeft, ChevronRight, ClipboardCheck, CreditCard, FileText, Globe, Hand, ListChecks, Megaphone, Package, ShoppingBag, Store, Target, TrendingUp, type LucideIcon } from "lucide-react";
import { StatusBadge } from "../../../components/status-badge";
import { AppButton } from "../../../components/app-button";
import { FieldLabel, TextArea, TextField } from "../../../components/app-field";

/* 시작할 때 묻는 세 가지 — 확인 화면과 고치기 화면이 같은 말을 쓴다. 40대 사장님이 바로 읽는 쉬운 말로(2026-11-30 사장님 승인 시안) */
const SETUP_CHOICES = {
  purpose: [["ideas", "아직 생각만 하고 있어요"], ["launch", "새로 사업을 시작해요"], ["improve", "이미 하고 있는 사업을 더 잘하고 싶어요"]],
  workplace: [["remote", "집에서 해요. 따로 필요 없어요"], ["shared", "작은 사무실을 빌릴래요"], ["shop", "가게나 작업할 곳이 필요해요"], ["unknown", "아직 모르겠어요"]],
  registered: [["yes", "이미 했어요"], ["no", "아직 안 했어요"], ["unknown", "잘 모르겠어요"]],
} as const;
const SETUP_KEYS = ["purpose", "workplace", "registered"] as const;
const SETUP_TITLES = ["지금 무엇을 하려고 하세요?", "가게나 사무실이 필요한가요?", "세무서에 사업 신고(사업자등록)를 하셨나요?"];
const SETUP_SHORT = { purpose: "지금 하려는 일", workplace: "가게 · 사무실", registered: "세무서에 사업 신고" } as const;
const SETUP_ICON: Record<typeof SETUP_KEYS[number], LucideIcon> = { purpose: Hand, workplace: Store, registered: FileText };
function setupLabel(key: typeof SETUP_KEYS[number], value: string) { return (SETUP_CHOICES[key] as ReadonlyArray<readonly [string, string]>).find(([v]) => v === value)?.[1] ?? value; }
/* 할 일 카드의 상태 말 — 끝낸 일은 흐리게 '끝', 미룬 일은 '나중에', 지금 할 일 하나만 파란 테두리와 알약 */
const STEP_STATUS = { decided: "대화에서 이미 정했어요", done: "끝", skipped: "나중에", pending: "아직 안 함", review: "다시 확인" } as const;
function stepStatus(state: LaunchState, step: LaunchStep): keyof typeof STEP_STATUS { return step.decided && !state.records[step.id] ? "decided" : launchStatus(state, step); }
/* 할 일마다 그림 하나 — 글을 읽기 전에 무슨 일인지 알아보게. 모르는 단계는 목록 그림 */
const STEP_ICON: Record<string, LucideIcon> = { offer: Package, operations: Target, license: ClipboardCheck, "workspace-choice": Store, workplace: Store, registration: FileText, "mail-order": ShoppingBag, tax: Calculator, website: Globe, payment: CreditCard, marketing: Megaphone, review: TrendingUp };
function StepIcon({ icon: Icon }: { icon: LucideIcon }) { return <span className={styles.cardIcon} aria-hidden="true"><Icon size={22} strokeWidth={2} /></span>; }

export default function LaunchWorkspace({ plan, onSaved }: { plan: Plan; onSaved: (plan: Plan) => void }) {
  const router = useRouter();
  const [state, setState] = useState(() => readLaunch(plan));
  /* 주소의 step(예: 주간 리포트 메일의 '올릴 글 보기' → marketing)이 있으면 그 단계를 바로 연다 */
  const [requestedStep] = useState(() => {
    if (typeof window === "undefined") return null;
    const step = new URLSearchParams(window.location.search).get("step");
    return step && launchSteps(plan, readLaunch(plan)).some(s => s.id === step) ? step : null;
  });
  /*
   * 처음 열면 대화에서 들은 내용으로 채운 값(launchDefaults)을 한 번 확인만 받는다 — 예전엔 세 질문을 처음부터 다시 물었다.
   * 'confirm' 확인 화면 · 0~2 바꾸기 화면 · null 준비 과정
   */
  const [config, setConfig] = useState<number | "confirm" | null>(state.configured || requestedStep ? null : "confirm");
  /* 열어 본 할 일 하나 — null 이면 할 일 카드 목록. 처음엔 목록을 보여 주고, 카드를 누르면 그 일을 연다(2026-11-30 · 예전엔 남은 첫 단계를 바로 펼치고 목록은 맨 아래에 접혀 있었다) */
  const [selected, setSelected] = useState<string | null>(requestedStep);
  const [note, setNote] = useState<string | null>(null);
  const [material, setMaterial] = useState<string | null>(null);
  /* 업종 준비 체크리스트에서 표시한 항목 — 메모처럼 단계를 저장할 때 함께 저장한다 */
  const [checked, setChecked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  /* '저장했어요.'는 잠깐만 보이고 사라진다(r37 글 점검) — 오류 · 서버 저장 안내는 남긴다 */
  useEffect(() => {
    if (message !== "저장했어요.") return;
    const timer = window.setTimeout(() => setMessage(current => (current === "저장했어요." ? "" : current)), 2000);
    return () => window.clearTimeout(timer);
  }, [message]);
  const [syncFailed, setSyncFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  /*
   * 예시 사업 — 이 기기에 없는 사업이라 저장(saveAnswers)이 실패해 '기록하지 못했어요. 사업을 다시 열어 주세요.'가 떴다(감사 r36).
   * 저장하지 않고 화면에서만 넘겨 보게 하고, 위에 '예시라 저장되지 않아요'와 내 사업 시작하기 링크를 둔다.
   */
  const sample = isSamplePlan(plan.id);
  /* 홈페이지 공개 상태 — 공개했으면 '홈페이지를 열었는지 확인' 단계는 끝난 것으로 본다(LaunchFacts) */
  const homepageNow = useHomepageStatus(sample ? null : plan.id);
  const facts = { homepage: homepageNow };
  const steps = launchSteps(plan, state, facts);
  const remaining = steps.find(s => ["pending", "review"].includes(launchStatus(state, s)));
  const current = steps.find(s => s.id === selected);
  const record = current ? state.records[current.id] : undefined;
  const agentRecipe = current ? launchStepRecipe(current.id) : null;
  const effectiveMaterial = material ?? record?.material ?? current?.material ?? "";
  const effectiveNote = note ?? record?.note ?? "";
  const effectiveChecked = checked ?? record?.checked ?? [];
  const drafting = note !== null || material !== null || checked !== null;
  /* 저장 안 한 체크·메모 — 새로고침·작업실 밖으로 나갈 때 묻는다(점검 r42: 메모를 적고 새로고침하면 아무 안내 없이 사라졌다) */
  useStudioDirty("launch-draft", !sample && drafting, "저장하지 않은 체크·메모가 있어요. 나가면 사라져요.");
  const done = steps.filter(s => launchStatus(state, s) === "done").length;
  const skipped = steps.filter(s => launchStatus(state, s) === "skipped").length;
  function top() { window.requestAnimationFrame(() => { heading.current?.scrollIntoView({ block: "start", behavior: "smooth" }); heading.current?.focus({ preventScroll: true }); }); }
  /*
   * 이 기기에 저장되면 true — 서버 저장이 잠깐 막혀도(요청이 많을 때 등) 다음 단계로 넘어간다.
   * 예전엔 서버 저장이 실패하면 기기에는 저장됐는데도 '다 했어요 · 다음'이 제자리였다. 서버 저장은 아래 '다시 시도'로 이어 간다.
   */
  const SYNC_PENDING = "이 기기에 저장했어요. 서버 저장은 연결을 확인한 뒤 아래 '서버 저장 다시 시도'를 눌러 주세요.";
  async function persist(next: LaunchState) {
    if (sample) { setState(next); setMessage(""); return { saved: true, synced: true }; }
    setBusy(true); setMessage("");
    const ok = saveAnswers(LAUNCH_KEY, next as unknown as Record<string, unknown>, plan.id);
    if (!ok) { setMessage("기록하지 못했어요. 사업을 다시 열어 주세요."); setBusy(false); return { saved: false, synced: false }; }
    setState(next);
    const saved = loadState().plans.find(p => p.id === plan.id); if (saved) onSaved(saved);
    const synced = await pushToServer();
    setSyncFailed(!synced);
    setMessage(synced ? "저장했어요." : SYNC_PENDING);
    setBusy(false); return { saved: true, synced };
  }
  async function saveStep(status: "pending" | "done" | "skipped", advance: boolean, preserveReview = false) {
    if (!current || busy) return false;
    const next = { ...state, records: { ...state.records, [current.id]: { status, signature: preserveReview && record ? record.signature : current.signature, note: effectiveNote, material: effectiveMaterial, ...(effectiveChecked.length ? { checked: effectiveChecked } : {}), at: new Date().toISOString() } } };
    const result = await persist(next);
    if (result.saved) {
      setNote(null); setMaterial(null); setChecked(null);
      /* 다음 단계로 넘어가면 앞 단계의 '저장했어요.'를 지운다 — 새 단계 화면에 그대로 남아 헷갈렸다. 서버 저장이 남았으면 그 안내는 남긴다 */
      if (advance) { setSelected(launchSteps(plan, next, facts).find(s => ["pending", "review"].includes(launchStatus(next, s)))?.id ?? null); setMessage(result.synced ? "" : SYNC_PENDING); top(); }
      return true;
    }
    return false;
  }
  /* 목록에서 카드를 눌러 그 일을 연다 — '저장했어요'가 다른 단계로 옮겨도 남아 있었다 */
  function selectStep(id: string) { setSelected(id); setNote(null); setMaterial(null); setChecked(null); setMessage(""); top(); }
  /* 목록으로 돌아가기 — 적던 체크·메모는 지금 상태 그대로 먼저 저장한다(끝낸 일을 고치다 돌아가도 '끝'이 풀리지 않게) */
  async function backToList() {
    if (busy) return;
    if (drafting && current && !await saveStep(record?.status ?? (current.decided ? "done" : "pending"), false, true)) return;
    setSelected(null); setNote(null); setMaterial(null); setChecked(null); setMessage(""); top();
  }
  async function switchToImprovement() {
    if (busy) return;
    const withDraft = current && drafting
      ? { ...state, records: { ...state.records, [current.id]: { status: record?.status ?? "pending", signature: current.signature, note: effectiveNote, material: effectiveMaterial, ...(effectiveChecked.length ? { checked: effectiveChecked } : {}), at: new Date().toISOString() } } }
      : state;
    if ((await persist(useOperatingWorkflow(withDraft))).saved) {
      setSelected("operations"); setNote(null); setMaterial(null); setChecked(null); top();
    }
  }
  const aiPrompt = current ? `${current.prompt}\n\n현재 단계 메모: ${effectiveNote.slice(0, 600) || "없음"}\n현재 자료: ${effectiveMaterial.slice(0, 600)}\n이전에 기록한 내용(사용자 제공, 외부 검증 아님):\n${steps.filter(s => s.id !== current.id && state.records[s.id]?.note).map(s => `${s.title}: ${state.records[s.id].note.slice(0, 100)}`).join("\n").slice(0, 700)}` : "";

  /*
   * 작업실 안(머리줄이 있는 작업실) — 모든 단계를 마쳤으면 다음 단계(홈페이지·유지보수)를 머리줄 오른쪽 파란 단추로 둔다(넓은 화면).
   * 단계마다의 '다 했어요 · 다음'은 체크·메모와 함께 저장하므로 칸 안 그 자리에 두고, 진행 수도 칸 안에 이미 있어 머리줄에 되풀이하지 않는다.
   * 머리줄은 칸 밖이라 링크는 작업실 탭 바꾸기(nav.push)로 보낸다. 단추 묶음은 바뀔 때만 새로 만든다.
   */
  const pane = useStudioPane();
  const studioNav = useStudioNav();
  const studioHeader = !!pane && !!studioNav?.setHeaderActions;
  const homepageStatus = homepageNow;
  const finished = config === null && !remaining;
  const next = studioHeader && finished ? journeyNext(plan, homepageStatus) : null;
  const nextHref = next?.href ?? null, nextTitle = next?.title ?? null;
  const headerNode = useMemo(() => {
    if (!studioHeader || !nextHref || !nextTitle) return null;
    return <div className={`${paneHeader.group} ${paneHeader.wideOnly}`}>
      <AppButton as="a" variant="primary" size="small" className={`${paneHeader.btn} ${paneHeader.primary}`} href={nextHref} onClick={event => {
        if (!studioNav || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault(); setActivePlan(plan.id); studioNav.push(nextHref);
      }}><small>다음 단계</small>{nextTitle}<ChevronRight size={16} aria-hidden="true" /></AppButton>
    </div>;
  }, [studioHeader, nextHref, nextTitle, studioNav, plan.id]);
  useStudioHeaderActions(headerNode);
  /*
   * 휴대폰 아래 막대의 파란 '다음 단계'(lovable 구조 2단계) — 모든 단계를 마쳤으면 머리줄 단추와 같은 다음 단계(홈페이지 · 유지보수)로,
   * 아직 남았으면 지금 할 단계로 데려간다(맨 위 제목에 초점).
   */
  useStudioCommand("launch-next", () => {
    if (nextHref && studioNav) { setActivePlan(plan.id); studioNav.push(nextHref); return; }
    if (config === null && !current && remaining) { selectStep(remaining.id); return; }
    top();
  }, !!pane);

  return <div className={styles.launch}>
    {/* PC 작업실은 늘 보이는 대화 칸에 같은 단추가 있다 — 여기 링크는 휴대폰·작업실 밖에서만(같은 단추 두 번 · PC 점검 2026-10-24) */}
    {sample && <p className={styles.notice} role="note">예시라 저장되지 않아요. <a className={`${styles.textLink} ${studioHeader ? styles.studioNarrowOnly : ""}`} href={newChatHref()}>대화로 내 사업 시작하기<ChevronRight size={18} aria-hidden="true" /></a></p>}
    {config === "confirm" ? <div className={styles.setup}>
      {/* 화면 이름(시작 준비)은 탭 · 알약에 이미 있어 여기서 또 적지 않는다(이름은 한 번 · 2026-11-30) */}
      {/* 예시 가게는 이미 문을 연 가게라 '새로 사업을 시작해요'가 어색했다 — 예시에는 둘러보기 문구로 */}
      <h2 ref={heading} tabIndex={-1}>{sample ? "준비 과정" : "이렇게 알고 있어요. 맞나요?"}</h2>
      {/* 세 가지를 아이콘 카드로 — 정한 것은 '정함', 아직 모르는 것은 '나중에'. 휴대폰은 위아래로, 넓은 칸은 옆으로 세 장 */}
      <div className={styles.cardsWrap}><ul className={`${styles.cards} ${styles.cardsThree}`}>{SETUP_KEYS.filter(key => key === "purpose" || state.purpose !== "ideas").map(key => {
        const later = key !== "purpose" && state[key] === "unknown";
        return <li key={key} className={`${styles.card} ${styles.setupCard}`}>
          <StepIcon icon={SETUP_ICON[key]} />
          <span className={styles.cardText}><small>{SETUP_SHORT[key]}</small><b>{sample && key === "purpose" ? "예시로 살펴보기" : setupLabel(key, state[key])}</b></span>
          <span className={styles.cardStatus} data-state={later ? "later" : "set"}>{later ? "나중에" : <><Check size={16} strokeWidth={2.5} aria-hidden="true" />정함</>}</span>
        </li>;
      })}</ul></div>
      {/* 설명 글은 두지 않는다 — 단추 이름(맞아요, 시작할게요 · 아니요, 고칠게요)이 할 일을 말한다(r37 글 점검) */}
      <div className={styles.confirmActions}><AppButton variant="primary" className={styles.primary} disabled={busy} onClick={async () => { if ((await persist({ ...state, configured: true })).saved) { setConfig(null); setSelected(null); top(); } }}>{busy ? "저장 중…" : sample ? "준비 과정 둘러보기" : "맞아요, 시작할게요"}</AppButton><AppButton variant="text" disabled={busy} onClick={() => { setConfig(0); top(); }}>아니요, 고칠게요</AppButton></div>
    </div> : config !== null ? <div className={styles.setup}>
      <span className={styles.eyebrow}>물음 {config + 1} / 3</span>
      <progress value={config + 1} max={3} aria-label="처음 고른 답 바꾸기" />
      <h2 ref={heading} tabIndex={-1}>{SETUP_TITLES[config]}</h2>
      <div className={styles.choices}>
        {SETUP_CHOICES[SETUP_KEYS[config]].map(([value, label]) => <button key={value} aria-pressed={value === state[SETUP_KEYS[config]]} onClick={() => setState({ ...state, [SETUP_KEYS[config]]: value })}>{label}</button>)}
      </div>
      <div className={styles.stepActions}>{config > 0 && <AppButton variant="secondary" className={styles.secondary} onClick={() => { setConfig(config - 1); top(); }}>이전</AppButton>}<AppButton variant="primary" className={styles.primary} disabled={busy} onClick={async () => { if (config < 2 && state.purpose !== "ideas") { setConfig(config + 1); top(); } else if ((await persist({ ...state, configured: true })).saved) { setConfig(null); setSelected(null); top(); } }}>{config === 2 || state.purpose === "ideas" ? "할 일 보기" : "다음"}</AppButton></div>
    </div> : current ? <>
      {/* 할 일 하나를 연 화면 — 맨 위에서 목록으로 돌아간다 */}
      <AppButton variant="text" className={styles.backToList} disabled={busy} onClick={() => void backToList()}><ChevronLeft size={18} aria-hidden="true" />할 일 목록</AppButton>
      <span className={styles.eyebrow}>{steps.findIndex(s => s.id === current.id) + 1} / {steps.length}</span>
      <h2 ref={heading} tabIndex={-1}>{current.title}</h2><p>{current.task}</p>
      {current.decided && !record && <StatusBadge tone="info" className={styles.decidedTag}>{current.decidedNote ?? STEP_STATUS.decided}</StatusBadge>}
      {launchStatus(state, current) === "review" && <div className={styles.notice}>사업 정보가 바뀌었어요. 이전 기록은 그대로 두었으니 지금 사업에 맞는지 다시 확인해 주세요.</div>}
      {current.checklist && <div className={styles.checklist} key={`check-${current.id}`}>
        <h3>준비할 것</h3>
        <ul>{current.checklist.needs.map((item, index) => <li key={item}><label><input type="checkbox" checked={effectiveChecked.includes(`need:${index}`)} onChange={e => setChecked(e.target.checked ? [...effectiveChecked, `need:${index}`] : effectiveChecked.filter(id => id !== `need:${index}`))} /><span>{item}</span></label></li>)}</ul>
        <h3>순서</h3>
        <ol>{current.checklist.steps.map((item, index) => <li key={item.title}><label><input type="checkbox" checked={effectiveChecked.includes(`step:${index}`)} onChange={e => setChecked(e.target.checked ? [...effectiveChecked, `step:${index}`] : effectiveChecked.filter(id => id !== `step:${index}`))} /><span><b>{index + 1}. {item.title}</b><small>{item.where}</small>{item.detail}</span></label></li>)}</ol>
        <h3>빠뜨리기 쉬운 것</h3>
        <ul className={styles.pitfalls}>{current.checklist.pitfalls.map(item => <li key={item}>{item}</li>)}</ul>
      </div>}
      {/* 대신 준비해 주는 일(사업자등록 등) — 적던 체크 · 메모를 먼저 저장하고 준비 화면으로. 설명서가 열린(ready) 단계에만 보인다 */}
      {agentRecipe && <div className={styles.services}><AppButton variant="secondary" className={styles.secondary} href={agentTaskHref(agentRecipe.id, plan.id)} data-agent-entry={agentRecipe.id} onClick={async (e: { preventDefault(): void }) => { if (!drafting) return; e.preventDefault(); if (await saveStep(record?.status ?? "pending", false, true)) router.push(agentTaskHref(agentRecipe.id, plan.id)); }}>넣을 내용 준비하기<ChevronRight size={18} aria-hidden="true" /></AppButton></div>}
      {/* 확인 목록은 펼쳐 둔다 — 자료 글 안에 접혀 있으면 단계가 비어 보였다(2026-10-22 결제 단계) */}
      {!current.checklist && current.checks?.length ? <div className={styles.checklist} key={`checks-${current.id}`}>
        <h3>확인할 것</h3>
        <ul>{current.checks.map((item, index) => <li key={item}><label><input type="checkbox" checked={effectiveChecked.includes(`check:${index}`)} onChange={e => setChecked(e.target.checked ? [...effectiveChecked, `check:${index}`] : effectiveChecked.filter(id => id !== `check:${index}`))} /><span>{item}</span></label></li>)}</ul>
      </div> : null}
      <details className={styles.material} key={current.id}><summary>{current.checklist ? "글로 복사하거나 고치기" : current.materialTitle}</summary><FieldLabel className={styles.field}>직접 수정할 수 있어요<TextArea aria-label="단계 자료 수정" rows={10} maxLength={20000} value={effectiveMaterial} onChange={e => setMaterial(e.target.value)} /></FieldLabel><div className={styles.editActions}><AppButton variant="secondary" className={styles.secondary} onClick={async () => { try { await navigator.clipboard.writeText(effectiveMaterial); setMessage("내용을 복사했어요."); } catch { setMessage("복사하지 못했어요. 내용을 선택해 복사해 주세요."); } }}>내용 복사</AppButton><AppButton variant="secondary" className={styles.secondary} onClick={() => setMaterial(current.material)}>현재 사업 정보로 초안 다시 채우기</AppButton></div><small>지금까지 알려 주신 내용으로 쓴 초안이에요. 안 정한 곳과 AI가 권한 내용은 확인하고 쓰세요.</small></details>
      <FieldLabel className={styles.field}>메모 (안 써도 돼요)<TextArea aria-label="실행 메모" rows={3} maxLength={10000} value={effectiveNote} onChange={e => setNote(e.target.value)} placeholder="정한 내용이나 실제로 확인한 내용을 남겨 주세요." /></FieldLabel>
      {current.id === "workplace" && <details><summary>받은 견적 비교하기</summary><p>가격은 직접 받은 견적만 입력하세요. 부가세 포함 기준을 맞춰 비교하며, 적정 시세를 판정하지 않아요.</p>{(state.quotes.length ? state.quotes : [{ name: "", monthly: "", deposit: "", initial: "" }, { name: "", monthly: "", deposit: "", initial: "" }]).map((quote, index, quotes) => <div className={styles.quote} key={index}><h3>견적 {index + 1}</h3>{([['name', '업체 이름'], ['monthly', '월 비용 합계'], ['deposit', '보증금'], ['initial', '초기 비용']] as const).map(([key, label]) => <FieldLabel className={styles.field} key={key}>{label}<TextField aria-label={`견적 ${index + 1} ${label}`} inputMode={key === "name" ? "text" : "numeric"} value={quote[key]} maxLength={key === "name" ? 100 : 20} placeholder={key === "name" ? "견적을 받은 업체" : "원 · 없으면 0"} onChange={e => { const raw = e.target.value.replace(/[^\d,억만천백원\s]/g, ""); const value = key === "name" ? e.target.value : /^[\d,]+$/.test(raw) ? raw.replace(/,/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",") : raw; setState({ ...state, quotes: quotes.map((q, i) => i === index ? { ...q, [key]: value } : q) }); }} />{key !== "name" && <QuoteAmountNote value={quote[key]} />}</FieldLabel>)}{quoteTotals(quote) ? <p>12개월 지출: {quoteTotals(quote)!.outflow.toLocaleString("ko-KR")}원<br />보증금 제외 비용: {quoteTotals(quote)!.fees.toLocaleString("ko-KR")}원</p> : <p>비용을 모두 입력하면 계산해요. 모르는 비용은 0원이 아니에요.</p>}</div>)}<small>월 비용이 12개월 동안 같다는 가정이며 보증금 회수 가능성은 별도 확인해야 해요.</small></details>}
      {current.service === "website" && <div className={styles.services}><AppButton variant="secondary" className={styles.secondary} onClick={() => { setActivePlan(plan.id); router.push(homepageHref(plan.id)); }}>내 사업 홈페이지 열기</AppButton><AppButton variant="secondary" className={styles.secondary} href="/account/support?category=website" target="_blank" rel="noopener noreferrer" aria-label="디자인·개발 견적 문의 (새 탭)">디자인·개발 견적 문의</AppButton><small>고객센터에 필요한 내용을 남겨 주세요. 문의만으로 결제되지는 않아요.</small></div>}
      {current.links && <div className={styles.resources}>{current.links.map(link => <a href={link.url} target="_blank" rel="noopener noreferrer" key={link.url}>{link.title}</a>)}<small>공식 안내 확인: 2026. 9. 9. · 기관 화면에서 최신 내용을 확인해 주세요.</small></div>}
      {current.id === "marketing" && <MarketingKitPanel plan={plan} onSaved={onSaved} />}
      {current.id === "tax" && <details><summary>근처 세무사 찾아보기</summary><FieldLabel className={styles.field}>희망 지역<TextField aria-label="세무사 희망 지역" maxLength={100} value={state.region} placeholder="예: 서울 마포구" onChange={e => setState({ ...state, region: e.target.value })} /></FieldLabel>{state.region.trim() && <a className={styles.textLink} target="_blank" rel="noopener noreferrer" href={`https://map.naver.com/p/search/${encodeURIComponent(`${state.region.trim()} 세무사`)}`}>지도에서 직접 찾아보기</a>}<p>외부 검색이며 제휴·추천·예약 서비스가 아니에요.</p></details>}
      {current.caution && <p className={styles.caution}>{current.caution}</p>}
      <Link className={styles.textLink} href={businessChatHref(plan.id, aiPrompt)} onClick={async e => { e.preventDefault(); if (await saveStep(record?.status ?? "pending", false, true)) router.push(businessChatHref(plan.id, aiPrompt)); }}>이 내용을 AI와 더 자세히 정하기</Link>
      <div className={styles.stepActions}><AppButton variant="secondary" className={styles.secondary} disabled={busy} onClick={() => void saveStep("skipped", true)}>나중에 할게요</AppButton><AppButton variant="primary" className={styles.primary} disabled={busy} onClick={() => void saveStep("done", true)}>{busy ? "저장 중…" : "다 했어요 · 다음"}</AppButton></div>
      <button className={styles.textLink} disabled={busy} onClick={() => void saveStep("pending", false)}>하는 중이에요 · 저장</button>
    </> : <>
      {readCoach(plan.answers)?.stage === "operating" && state.purpose === "launch" && <div className={styles.notice}>
        <p>이제 운영 중인 사업이에요. 시작할 때 남긴 기록은 그대로 두고, 할 일을 운영 중인 사업에 맞게 바꿀 수 있어요.</p>
        <AppButton variant="secondary" className={styles.secondary} disabled={busy} onClick={() => void switchToImprovement()}>{"'운영 중'으로 바꾸기"}</AppButton>
      </div>}
      {!remaining && <div className={styles.finish}><h2 ref={heading} tabIndex={-1}>{state.purpose === "ideas" ? "아이디어를 정리했어요" : skipped ? "남은 일은 미뤄 뒀어요" : "준비를 다 마쳤어요"}</h2><p>{skipped ? `${skipped}개는 미뤄 뒀어요. 아래에서 눌러 언제든 이어서 할 수 있어요.` : "끝낸 일도 아래에서 다시 열어 고칠 수 있어요."}</p><p>여기 적은 것은 내 준비 기록이에요. 실제 계약 · 신고 · 연결이 끝났다는 뜻은 아니에요.</p><AppButton variant="primary" className={styles.primary} href={businessChatHref(plan.id, "현재 사업의 다음 개선 방향을 함께 정하고 싶어요.")}>대화로 다음 방향 정하기<ChevronRight size={18} aria-hidden="true" /></AppButton></div>}
      {/* 할 일 목록 — 한 줄로 얼마나 했는지, 그 아래 할 일마다 카드 한 장(휴대폰 한 줄 · 넓은 칸 두 줄). 카드를 누르면 그 일이 열린다 */}
      <div className={styles.progressHeading}>{remaining ? <h2 ref={heading} tabIndex={-1} className={styles.count}>{steps.length}개 중 {done}개 끝냈어요{skipped ? ` · 미뤄 둔 일 ${skipped}개` : ""}</h2> : <span className={styles.count}>{steps.length}개 중 {done}개 끝냈어요{skipped ? ` · 미뤄 둔 일 ${skipped}개` : ""}</span>}<button className={styles.textLink} onClick={() => { setConfig(0); top(); }}>처음 고른 답 바꾸기</button></div>
      <div className={styles.cardsWrap}><ul className={`${styles.cards} ${styles.cardsTwo}`}>{steps.map(step => {
        const status = stepStatus(state, step), now = step.id === remaining?.id;
        const closed = status === "done" || status === "decided";
        return <li key={step.id}><button type="button" className={`${styles.card} ${styles.stepCard}`} data-state={now ? "now" : closed ? "done" : status} aria-current={now ? "step" : undefined} disabled={busy} onClick={() => selectStep(step.id)}>
          <StepIcon icon={STEP_ICON[step.id] ?? ListChecks} />
          <span className={styles.cardText}><b>{step.title}</b>{status === "decided" && <small>{step.decidedNote ?? STEP_STATUS.decided}</small>}</span>
          {now ? <span className={styles.cardStatus} data-state="now">{status === "review" ? "다시 확인" : "지금 할 일"}</span>
            : closed ? <span className={styles.cardStatus} data-state="done"><Check size={16} strokeWidth={2.5} aria-hidden="true" />끝</span>
            : status === "pending" ? <span className={styles.srOnly}>{STEP_STATUS.pending}</span>
            : <span className={styles.cardStatus} data-state={status}>{STEP_STATUS[status]}</span>}
        </button></li>;
      })}</ul></div>
      <Link className={styles.textLink} href={agentBoardHref(plan.id)} data-agent-entry="board">대신 준비해 드리는 일 보기<ChevronRight size={18} aria-hidden="true" /></Link>
    </>}
    {message && <p role="status">{message}</p>}
    {syncFailed && <AppButton variant="secondary" className={styles.secondary} disabled={busy} onClick={() => void persist(state)}>서버 저장 다시 시도</AppButton>}
  </div>;
}

/** '300만'처럼 단위로 적으면 '= 300만원 (3,000,000원)'으로 어떻게 읽었는지 바로 보여 준다. 읽을 수 없으면 예시를 보여 준다 */
function QuoteAmountNote({ value }: { value: string }) {
  if (!value.trim() || /^[\d,]+$/.test(value.trim())) return null;
  const amount = quoteAmount(value);
  return <small aria-live="polite">{amount === null ? "숫자만 적어 주세요 (예: 3000000, 300만)" : `= ${wonLabel(amount)} (${amount.toLocaleString("ko-KR")}원)`}</small>;
}
