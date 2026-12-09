"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { EXPLORE_TASK_EMOJI, EXPLORE_TASKS } from "../../../../../lib/explore/tasks";
import {
  SHOWCASE_COLLAB_KINDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_NOTE_TEXT, SHOWCASE_QUESTION_MAX, SHOWCASE_RISKS,
  showcaseManLabel, showcaseMonthProfit, showcaseStartTotal, showcaseBackerFaces, showcaseCampaignFull, showcaseCampaignOpen, showcaseCategoryLabel, showcaseCollabLabel, showcaseCostLabel, showcaseDefaultAmount, showcasePayback, showcaseRevenueLabel, showcaseStageLine, showcaseStartHref, showcaseStepHref,
  type ShowcaseBusiness, type ShowcaseCollabKind,
} from "../../../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository, showcaseRegularOpen, type ShowcaseReaction, type ShowcaseViewerState } from "../../../../../lib/explore/showcase-store";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import { InvestConfirm } from "./InvestConfirm";
import InvestPanel, { won } from "./InvestPanel";
import { OwnerSheet } from "./OwnerSheet";

/*
 * 사업 구경 상세 — 목업 사업 하나. 틀 = 하위 화면(R-LAYOUT-3: ← 원 44 + 가운데 제목 · 탭 줄 없음 · 회색 바탕) 위에 흰 카드를 층층이 놓는다.
 * 층(위 → 아래 · data-showcase-layer)
 *   hero     대표 그림 + 사업 이름 + 한 줄 소개 + '예시로 만든 사업이에요' · 응원 · 저장 · 단골 칩
 *   owner    하는 사람 — 얼굴 원(이름 첫 글자) + 이름(가명) + 한 줄 이력 + 지금까지 한 사업 수. 누르면 프로필 시트(OwnerSheet)
 *   about    어떤 사업인지 — 파는 것 · 사는 사람 · 어디서 · 지금 단계 · 시작 비용 · 한 달 매출
 *   note     시작 노트(오늘창업이 쓴 따라 하기 메모) — 시작 비용 나눔 + 합계 · 한 달 손익 예시(영업 중만) · 이렇게 시작해요(찾아보기 일감 주소 — 누르면 그 일을 맡긴다) ·
 *            조심할 점 · [이 사업처럼 시작하기](사업 번호만 싣는 대화 주소)
 *   numbers · returns · fee   모집 중인 사업만(InvestPanel) — 숫자 · 돌려받는 것(보상형) 또는 예상 수익 세 경우(수익 나눔형 · 준비 중) · 수수료
 *   risks    위험 · 알아 둘 것
 *   news     소식(진행 글) — 있을 때만
 *   backers  참여한 사람들(얼굴 원 겹쳐 놓기) — 모집 중인 사업만
 *   more     협업 제안 · 질문 남기기(줄을 누르면 그 자리에서 펼침)
 *   dock     아래 고정 검정 알약 하나 — 모집 중이면 [○원 모의 투자하기 / 참여하기](누르면 확인 시트 InvestConfirm 이 먼저 — 넣은 뒤에는 취소), 아니면 [이 사업처럼 시작하기]
 *            아래에서 한 일(취소)의 결과 한 줄은 단추 바로 위에(맨 위 상태 줄은 내려와 있으면 안 보인다)
 *   시작 노트의 단계 줄 · [이 사업처럼 시작하기]는 대화 초안에 이 사업 맥락(이름 · 업종 · 지역 · 한 줄)이 이어진다(주소에는 번호만 — showcaseStepHref · showcaseStartHref)
 * 행동은 모두 이 기기에만 남는다 · 누르면 반드시 무엇이 바뀐다(ui-rules '죽은 단추 없음'). 실제 돈은 오가지 않는다(모의).
 * 틀 안 화면이라 틀 부품만 쓴다 — 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/ui-rules.d/showcase-frame.mjs
 */
export const SHOWCASE_DETAIL_TITLE = "사업 구경";
export const SHOWCASE_BACK = { href: "/plan/explore#showcase", label: "찾아보기로 돌아가기" };
type Panel = "collab" | "question" | null;
const EMPTY: ShowcaseViewerState = { cheered: false, saved: false, regular: false, invest: null, collab: null, questions: [] };

export default function ShowcaseDetail({ business, realSlot = false }: { business: ShowcaseBusiness; /** 실제 결제 자리('준비 중') — 운영자 전용 스위치, 기본 꺼짐 */ realSlot?: boolean }) {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const campaign = business.campaign;
  const [state, setState] = useState<ShowcaseViewerState>(EMPTY);
  const [cheers, setCheers] = useState(business.cheers);
  const [panel, setPanel] = useState<Panel>(null);
  const [profile, setProfile] = useState(false);
  const [status, setStatus] = useState("");
  const [collab, setCollab] = useState<ShowcaseCollabKind | null>(null);
  const [question, setQuestion] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [amount, setAmount] = useState<number>(() => (campaign ? showcaseDefaultAmount(campaign) : 0));
  const [confirming, setConfirming] = useState(false);
  const [dockStatus, setDockStatus] = useState("");

  useEffect(() => {
    let live = true;
    (async () => { const viewer = await repo.viewer(business.id); const count = await repo.cheers(business); if (live) { setState(viewer); setCheers(count); setNow(new Date()); } })();
    return () => { live = false; };
  }, [repo, business]);

  // 결과 한 줄은 누른 자리 가까이 — 맨 위 칩(응원 · 저장 · 단골)은 맨 위 줄, 협업 · 질문은 그 펼친 칸 안
  const [statusAt, setStatusAt] = useState<"hero" | "panel">("hero");
  async function act(reaction: ShowcaseReaction, done: (next: ShowcaseViewerState) => string, at: "hero" | "panel" = "hero") {
    setStatusAt(at);
    const result = await repo.react(business.id, reaction);
    if (!result.ok) { setStatus(result.message); return result; }
    setState(result.state); setCheers(await repo.cheers(business)); setStatus(done(result.state));
    return result;
  }
  // 아래 고정 자리에서 한 일 — 결과 한 줄을 단추 바로 위에
  async function actDock(reaction: ShowcaseReaction, done: string) {
    const result = await repo.react(business.id, reaction);
    if (!result.ok) { setDockStatus(result.message); return; }
    setState(result.state); setCheers(await repo.cheers(business)); setDockStatus(done);
  }
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));
  const start = showcaseStartHref(business.id);
  const did = business.did.map((id) => EXPLORE_TASKS.find((task) => task.id === id)?.title).filter(Boolean) as string[];
  const stageLine = showcaseStageLine(business, now);
  // 모집 기간 안 · 넣은 것 취소는 다 모았어도 된다 / 새로 넣기는 목표를 다 모으지 않았을 때만
  const open = campaign ? showcaseCampaignOpen(campaign, now) : false;
  const full = campaign ? showcaseCampaignFull(campaign) : false;
  const payback = campaign ? showcasePayback(campaign) : null;
  const verb = payback === "reward" ? "참여" : "투자";

  return <SubScreen id="showcase" title={SHOWCASE_DETAIL_TITLE} tone="gray" back={SHOWCASE_BACK}><div className={styles.detail} data-showcase-screen="">
    <section className={styles.layer} data-showcase-layer="hero">
      <div className={styles.art} aria-hidden="true" data-showcase-art="">{business.emoji}</div>
      <div className={styles.title} data-showcase-detail={business.id}>
        <h1>{business.name}</h1>
        <p className={styles.text}>{business.line}</p>
        <p className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · 응원 {cheers.toLocaleString("ko-KR")}</p>
      </div>
      <p className={styles.small} role="note" data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL} · 이름과 숫자는 지어낸 것이에요</p>
      <div className={styles.actions}>
        <button type="button" className={explore.chip} aria-pressed={state.cheered} onClick={() => act({ kind: "cheer" }, (next) => (next.cheered ? "응원했어요" : "응원을 거뒀어요"))} data-showcase-action="cheer">{state.cheered ? "응원했어요" : "응원하기"}</button>
        <button type="button" className={explore.chip} aria-pressed={state.saved} onClick={() => act({ kind: "save" }, (next) => (next.saved ? "저장했어요 · 사업 구경 '내 참여 · 저장'에서 다시 볼 수 있어요" : "저장을 뺐어요"))} data-showcase-action="save">{state.saved ? "저장됨" : "관심 저장"}</button>
        {showcaseRegularOpen(business) ? <button type="button" className={explore.chip} aria-pressed={state.regular} onClick={() => act({ kind: "regular" }, (next) => (next.regular ? "단골 관심을 표시했어요" : "단골 관심을 뺐어요"))} data-showcase-action="regular">{state.regular ? "단골이에요" : "단골 되기"}</button> : null}
      </div>
      <p className={styles.status} role="status" data-showcase-status="">{statusAt === "hero" ? status : ""}</p>
    </section>

    <section className={styles.layer} data-showcase-layer="owner">
      <h2>하는 사람</h2>
      <button type="button" className={styles.owner} aria-haspopup="dialog" aria-expanded={profile} onClick={() => setProfile(!profile)} data-showcase-owner-open="">
        <span className={styles.face} aria-hidden="true" data-showcase-face="">{business.owner.slice(0, 1)}</span>
        <span className={styles.ownerText}>
          <span className={styles.ownerName}>대표 {business.owner}(가명)</span>
          <span className={styles.ownerLine}>{business.ownerProfile.career} · 사업 {business.ownerProfile.ventures}개째</span>
        </span>
        <ChevronRight className={styles.chevron} size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    </section>

    <section className={styles.layer} data-showcase-layer="about">
      <h2>어떤 사업인지</h2>
      <p className={styles.text}>{business.story}</p>
      <dl className={styles.rows}>
        <div><dt>파는 것</dt><dd>{business.about.sells}</dd></div>
        <div><dt>사는 사람</dt><dd>{business.about.buyers}</dd></div>
        <div><dt>어디서</dt><dd>{business.region}</dd></div>
        <div><dt>지금 단계</dt><dd data-showcase-stage="">{stageLine}</dd></div>
        <div><dt>시작 비용</dt><dd>{showcaseCostLabel(business.costBand)}</dd></div>
        <div><dt>한 달 매출</dt><dd>{showcaseRevenueLabel(business.revenue)}</dd></div>
        <div><dt>오늘창업으로 한 일</dt><dd>{did.join(" · ")}</dd></div>
      </dl>
    </section>

    <section className={styles.layer} data-showcase-layer="note">
      <h2>{SHOWCASE_NOTE_TEXT.title}</h2>
      <p className={styles.small}>{SHOWCASE_NOTE_TEXT.by}</p>
      <p className={styles.noteHead}>{SHOWCASE_NOTE_TEXT.costs}</p>
      <dl className={styles.noteRows} data-showcase-note="costs">
        {business.note.costs.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{showcaseManLabel(item.amount)}</dd></div>)}
        <div data-showcase-note-sum=""><dt>{SHOWCASE_NOTE_TEXT.total}</dt><dd>{showcaseManLabel(showcaseStartTotal(business.note))}</dd></div>
      </dl>
      {business.note.month ? <>
        <p className={styles.noteHead}>{SHOWCASE_NOTE_TEXT.month}</p>
        <dl className={styles.noteRows} data-showcase-note="month">
          <div><dt>{SHOWCASE_NOTE_TEXT.sales}</dt><dd>{showcaseManLabel(business.note.month.sales)}</dd></div>
          {business.note.month.costs.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>− {showcaseManLabel(item.amount)}</dd></div>)}
          <div data-showcase-note-sum=""><dt>{SHOWCASE_NOTE_TEXT.profit}</dt><dd>{showcaseManLabel(showcaseMonthProfit(business.note) ?? 0)}</dd></div>
        </dl>
      </> : null}
      <p className={styles.noteHead}>{SHOWCASE_NOTE_TEXT.steps}</p>
      <ol className={styles.stepList} data-showcase-note="steps">{business.note.steps.map((id, index) => {
        const task = EXPLORE_TASKS.find((item) => item.id === id), href = showcaseStepHref(business.id, id);
        return task && href ? <li key={id}><Link href={href} className={styles.rowLink} data-showcase-step={id}><span className={styles.stepText}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span>{EXPLORE_TASK_EMOJI[id]} {task.title}</span><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></Link></li> : null;
      })}</ol>
      <p className={styles.text} data-showcase-caution=""><b>{SHOWCASE_NOTE_TEXT.caution}</b> · {business.note.caution}</p>
      {start ? <Link href={start} className={styles.rowLink} data-showcase-action="start">{SHOWCASE_NOTE_TEXT.start}<ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></Link> : null}
    </section>

    {campaign ? <InvestPanel business={business} campaign={campaign} pledge={state.invest} now={now} amount={amount} onAmount={setAmount} realSlot={realSlot} /> : null}

    <section className={styles.layer} data-showcase-layer="risks">
      <h2>위험 · 알아 둘 것</h2>
      <ul className={styles.bullets}>
        {(payback ? SHOWCASE_RISKS[payback] : []).map((line) => <li key={line}>{line}</li>)}
        {campaign ? <li>마감 전까지는 언제든 취소할 수 있어요</li> : null}
        <li>응원 · 질문{campaign ? ` · 모의 ${verb}` : ""}는 이 기기에만 남아요</li>
      </ul>
    </section>

    {business.updates.length ? <section className={styles.layer} data-showcase-layer="news">
      <h2>소식</h2>
      <ul className={styles.news}>{business.updates.map((item) => <li key={item.at}><time dateTime={item.at}>{item.at.replaceAll("-", ". ")}</time><span>{item.text}</span></li>)}</ul>
    </section> : null}

    {campaign ? <section className={styles.layer} data-showcase-layer="backers">
      <h2>참여한 사람들</h2>
      <div className={styles.faces} data-showcase-people="">
        {showcaseBackerFaces(business).map((initial, index) => <span key={index} className={styles.face} aria-hidden="true">{initial}</span>)}
        <p>{(campaign.backers + (state.invest ? 1 : 0)).toLocaleString("ko-KR")}명</p>
      </div>
    </section> : null}

    <section className={styles.layer} data-showcase-layer="more"><div className={styles.menu}>
      <button type="button" className={styles.rowLink} aria-expanded={panel === "collab"} onClick={() => toggle("collab")} data-showcase-toggle="collab">협업 제안{state.collab ? " · 보냄" : ""}<ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
      {panel === "collab" ? <div className={styles.open} data-showcase-panel="collab">
        <p className={styles.small}>예시 사업이라 사장님께 전해지지 않아요</p>
        {statusAt === "panel" && status ? <p className={styles.status} role="status" data-showcase-panel-status="">{status}</p> : null}
        {state.collab ? <>
          <p className={styles.text}>{showcaseCollabLabel(state.collab)} 제안을 남겼어요</p>
          <div className={styles.actions}><button type="button" className={explore.chip} onClick={() => act({ kind: "collab", collab: null }, () => "협업 제안을 거뒀어요", "panel")} data-showcase-action="collab-cancel">제안 거두기</button></div>
        </> : <>
          <div className={styles.pickRow} role="group" aria-label="협업 종류">
            {SHOWCASE_COLLAB_KINDS.map((kind) => <button key={kind.id} type="button" className={explore.chip} aria-pressed={collab === kind.id} onClick={() => setCollab(kind.id)} data-showcase-collab={kind.id}>{kind.label}</button>)}
          </div>
          <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!collab} onClick={() => collab && act({ kind: "collab", collab }, () => "협업 제안을 남겼어요 · 예시라 실제로 전해지지는 않아요", "panel")} data-showcase-action="collab">제안 남기기</button>
        </>}
      </div> : null}
      <button type="button" className={styles.rowLink} aria-expanded={panel === "question"} onClick={() => toggle("question")} data-showcase-toggle="question">질문 남기기{state.questions.length ? ` · ${state.questions.length}` : ""}<ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
      {panel === "question" ? <div className={styles.open} data-showcase-panel="question">
        <p className={styles.small}>예시 사업이라 답이 오지 않아요</p>
        {statusAt === "panel" && status ? <p className={styles.status} role="status" data-showcase-panel-status="">{status}</p> : null}
        <textarea className={styles.field} aria-label="질문" value={question} maxLength={SHOWCASE_QUESTION_MAX} placeholder="궁금한 점을 적어 주세요" onChange={(event) => setQuestion(event.target.value)} data-showcase-question="" />
        <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!question.trim()} onClick={() => act({ kind: "question", text: question }, () => { setQuestion(""); return "질문을 남겼어요 · 이 기기에만 남고 답은 오지 않아요"; }, "panel")} data-showcase-action="question">질문 남기기</button>
        {state.questions.length ? <ul className={styles.questions}>{state.questions.map((item) => <li key={item.at}>{item.text}</li>)}</ul> : null}
      </div> : null}
    </div></section>

    <div className={styles.dock} data-showcase-dock="">
      {dockStatus ? <p className={styles.dockStatus} role="status" data-showcase-dock-status="">{dockStatus}</p> : null}
      {campaign && open && (state.invest || !full) ? (state.invest
        ? <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={() => actDock({ kind: "invest", amount: null }, `모의 ${verb}를 취소했어요 · 다시 고를 수 있어요`)} data-showcase-action="invest-cancel"><span data-showcase-pledge="">모의 {verb} {won(state.invest.amount)}</span> · 취소하기</button>
        : <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!amount} onClick={() => { setDockStatus(""); setConfirming(true); }} data-showcase-action="invest">{won(amount)} 모의 {verb}하기</button>)
        : start ? <Link href={start} className={explore.sheetStart} data-showcase-action="start" data-showcase-dock-start="">이 사업처럼 시작하기 →</Link> : null}
    </div>
    {profile ? <OwnerSheet business={business} stageLine={stageLine} onClose={() => setProfile(false)} /> : null}
    {confirming && campaign ? <InvestConfirm business={business} campaign={campaign} amount={amount} onClose={() => setConfirming(false)}
      onConfirm={async () => { const result = await act({ kind: "invest", amount }, (next) => (next.invest ? `${won(next.invest.amount)} 모의 ${verb}했어요` : "")); return result.ok ? { ok: true } : { ok: false, message: result.message }; }} /> : null}
  </div></SubScreen>;
}
