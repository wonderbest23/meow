"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { fieldTag, stageTag } from "../../../../../lib/explore/taste";
import { HUB_TEXT } from "../../../../../lib/startup-hub/text";
import { sampleFrom } from "../../../../../lib/open/open-config";
import { keepFrom } from "../../use-open";
import { learnOnDevice } from "../../use-taste";
import { EXPLORE_TASKS } from "../../../../../lib/explore/tasks";
import {
  SHOWCASE_COLLAB_KINDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_NOTE_TEXT, SHOWCASE_QUESTION_MAX, SHOWCASE_REWARD_TEXT, SHOWCASE_RISKS,
  showcaseDetailHref, showcaseManLabel, showcaseMonthProfit, showcasePhoto, showcaseStartTotal, showcaseCampaignFull, showcaseCampaignOpen, showcaseCategoryLabel, showcaseCollabLabel, showcaseDefaultAmount, showcaseRevenueLabel, showcaseStageLine, showcaseStartHref, showcaseStepHref,
  type ShowcaseBusiness, type ShowcaseCollabKind,
} from "../../../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository, showcaseRegularOpen, type ShowcaseReaction, type ShowcaseViewerState } from "../../../../../lib/explore/showcase-store";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import { RewardConfirm } from "./RewardConfirm";
import RewardPanel, { won } from "./RewardPanel";
import { OwnerSheet } from "./OwnerSheet";

/*
 * 사업 구경 상세 — 목업 사업 하나. 모양은 나노바나나 3 시안(lib/look/editorial.json): 화면 폭 사진 → 큰 이름 → 돈 표 → 순서. 상자 없이 가는 줄로 나눈다.
 * 층(위 → 아래 · data-showcase-layer)
 *   hero     사진(화면 폭) + 사업 이름 + 한 줄 소개 + '예시 사업' · 응원 · 저장 · 단골(글자 단추)
 *   note     시작 노트(오늘창업이 쓴 따라 하기 메모) — 시작 비용 나눔 + 합계 · 한 달 손익 예시(영업 중만 — 남는 돈은 초록) · 이렇게 시작해요(찾아보기 일감 주소 — 누르면 그 일을 맡긴다) · 조심할 점
 *   about    어떤 사업인지 — 파는 것 · 사는 사람 · 어디서 · 지금 단계 · 한 달 매출
 *   owner    하는 사람 — 이름(가명) + 한 줄 이력 + 지금까지 한 사업 수. 누르면 프로필 시트(OwnerSheet)
 *   numbers · rewards · fee   예시 모집이 있는 사업만(RewardPanel) — 숫자 · 보상 단계(보상형 하나 — 2026-12-09) · 수수료
 *   risks    위험 · 알아 둘 것
 *   news     소식(진행 글) — 있을 때만
 *   backers  참여한 사람 수 — 모집 중인 사업만
 *   more     협업 제안 · 질문 남기기(줄을 누르면 그 자리에서 펼침)
 *   dock     아래 고정 — 검정 단추 하나 + 글자 단추 [공유]. 모집 중이면 [○원 예시로 참여하기](누르면 확인 시트 RewardConfirm 이 먼저 — 넣은 뒤에는 취소), 아니면 [가져와서 고치기]
 *            [가져와서 고치기] = 이 사업으로 대화를 연다(주소에는 번호만 — showcaseStartHref). [공유] = 휴대폰의 공유 창, 없으면 주소 복사
 *            아래에서 한 일(취소 · 공유)의 결과 한 줄은 단추 바로 위에(맨 위 상태 줄은 내려와 있으면 안 보인다)
 * 행동은 모두 이 기기에만 남는다 · 누르면 반드시 무엇이 바뀐다(ui-rules '죽은 단추 없음'). 실제 결제는 되지 않는다(예시 모집 · 체험).
 * 틀 안 화면이라 틀 부품만 쓴다 — 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/ui-rules.d/showcase-frame.mjs
 */
export const SHOWCASE_DETAIL_TITLE = "사업 구경";
export const SHOWCASE_BACK = { href: "/plan/explore#showcase", label: "찾아보기로 돌아가기" };
type Panel = "collab" | "question" | null;
const EMPTY: ShowcaseViewerState = { cheered: false, saved: false, regular: false, pledge: null, collab: null, questions: [] };

export default function ShowcaseDetail({ business }: { business: ShowcaseBusiness }) {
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
  // 이 사업이 마음에 들었다 — 맞춤 순서가 배운다(이 기기에만)
  const tags = [fieldTag(business.category), stageTag(business.stage)];
  async function share() {
    const url = new URL(showcaseDetailHref(business.id), window.location.origin).href;
    try {
      if (typeof navigator.share === "function") { await navigator.share({ title: business.name, text: business.line, url }); return; }
      await navigator.clipboard.writeText(url); setDockStatus(HUB_TEXT.shared);
    } catch (error) { if ((error as Error)?.name !== "AbortError") setDockStatus(HUB_TEXT.shareFailed); }
  }
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));
  const start = showcaseStartHref(business.id);
  /** 어디서 가져왔는지 이 기기에 남긴다 — 내 사업을 올릴 때 '○○에서 시작'이 된다 */
  const take = () => { learnOnDevice(tags, "start"); keepFrom({ id: sampleFrom(business.id), name: business.name }); };
  const did = business.did.map((id) => EXPLORE_TASKS.find((task) => task.id === id)?.title).filter(Boolean) as string[];
  const stageLine = showcaseStageLine(business, now);
  // 모집 기간 안 · 넣은 것 취소는 다 모았어도 된다 / 새로 넣기는 목표를 다 모으지 않았을 때만
  const open = campaign ? showcaseCampaignOpen(campaign, now) : false;
  const full = campaign ? showcaseCampaignFull(campaign) : false;

  return <SubScreen id="showcase" title={SHOWCASE_DETAIL_TITLE} tone="white" back={SHOWCASE_BACK}><div className={styles.detail} data-showcase-screen="">
    <section className={styles.layer} data-showcase-layer="hero">
      <img className={styles.art} src={showcasePhoto(business.id)} alt="" width={716} height={537} decoding="async" data-showcase-art="" />
      <div className={styles.title} data-showcase-detail={business.id}>
        <h2>{business.name}</h2>
        <p className={styles.text}>{business.line}</p>
        <p className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · 응원 {cheers.toLocaleString("ko-KR")}</p>
      </div>
      <p className={styles.small} role="note" data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL} · 이름과 숫자는 지어낸 것이에요 · {HUB_TEXT.photoNote}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.textButton} aria-pressed={state.cheered} onClick={() => act({ kind: "cheer" }, (next) => (next.cheered ? "응원했어요" : "응원을 거뒀어요"))} data-showcase-action="cheer">{state.cheered ? "응원했어요" : "응원하기"}</button>
        <button type="button" className={styles.textButton} aria-pressed={state.saved} onClick={() => act({ kind: "save" }, (next) => { if (next.saved) learnOnDevice(tags, "save"); return (next.saved ? "저장했어요 · 사업 구경 '내 참여 · 저장'에서 다시 볼 수 있어요" : "저장을 뺐어요"); })} data-showcase-action="save">{state.saved ? "저장됨" : "관심 저장"}</button>
        {showcaseRegularOpen(business) ? <button type="button" className={styles.textButton} aria-pressed={state.regular} onClick={() => act({ kind: "regular" }, (next) => (next.regular ? "단골 관심을 표시했어요" : "단골 관심을 뺐어요"))} data-showcase-action="regular">{state.regular ? "단골이에요" : "단골 되기"}</button> : null}
      </div>
      <p className={styles.status} role="status" data-showcase-status="">{statusAt === "hero" ? status : ""}</p>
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
          <div data-showcase-note-sum="profit"><dt>{SHOWCASE_NOTE_TEXT.profit}</dt><dd>{showcaseManLabel(showcaseMonthProfit(business.note) ?? 0)}</dd></div>
        </dl>
      </> : null}
      <p className={styles.noteHead}>{SHOWCASE_NOTE_TEXT.steps}</p>
      <ol className={styles.stepList} data-showcase-note="steps">{business.note.steps.map((id, index) => {
        const task = EXPLORE_TASKS.find((item) => item.id === id), href = showcaseStepHref(business.id, id);
        return task && href ? <li key={id}><Link href={href} className={styles.rowLink} data-showcase-step={id}><span className={styles.stepText}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span>{task.title}</span><ChevronRight size={18} strokeWidth={2} aria-hidden="true" /></Link></li> : null;
      })}</ol>
      <p className={styles.text} data-showcase-caution=""><b>{SHOWCASE_NOTE_TEXT.caution}</b> · {business.note.caution}</p>
      {campaign && start ? <Link href={start} className={styles.plain} onClick={take} data-showcase-action="start">{HUB_TEXT.take}</Link> : null}
    </section>

    <section className={styles.layer} data-showcase-layer="about">
      <h2>어떤 사업인지</h2>
      <p className={styles.text}>{business.story}</p>
      <dl className={styles.rows}>
        <div><dt>파는 것</dt><dd>{business.about.sells}</dd></div>
        <div><dt>사는 사람</dt><dd>{business.about.buyers}</dd></div>
        <div><dt>어디서</dt><dd>{business.region}</dd></div>
        <div><dt>지금 단계</dt><dd data-showcase-stage="">{stageLine}</dd></div>
        <div><dt>한 달 매출</dt><dd>{showcaseRevenueLabel(business.revenue)}</dd></div>
        <div><dt>오늘창업으로 한 일</dt><dd>{did.join(" · ")}</dd></div>
      </dl>
    </section>

    <section className={styles.layer} data-showcase-layer="owner">
      <h2>하는 사람</h2>
      <button type="button" className={styles.owner} aria-haspopup="dialog" aria-expanded={profile} onClick={() => setProfile(!profile)} data-showcase-owner-open="">
        <span className={styles.ownerText}>
          <span className={styles.ownerName}>대표 {business.owner}(가명)</span>
          <span className={styles.ownerLine}>{business.ownerProfile.career} · 사업 {business.ownerProfile.ventures}개째</span>
        </span>
        <ChevronRight className={styles.chevron} size={18} strokeWidth={2} aria-hidden="true" />
      </button>
    </section>

    {campaign ? <RewardPanel campaign={campaign} pledge={state.pledge} now={now} amount={amount} onAmount={setAmount} /> : null}

    <section className={styles.layer} data-showcase-layer="risks">
      <h2>{SHOWCASE_REWARD_TEXT.risks}</h2>
      <ul className={styles.bullets}>
        {(campaign ? SHOWCASE_RISKS : []).map((line) => <li key={line}>{line}</li>)}
        {campaign ? <li>{SHOWCASE_REWARD_TEXT.cancel}</li> : null}
        <li>{SHOWCASE_REWARD_TEXT.local(Boolean(campaign))}</li>
      </ul>
    </section>

    {business.updates.length ? <section className={styles.layer} data-showcase-layer="news">
      <h2>소식</h2>
      <ul className={styles.news}>{business.updates.map((item) => <li key={item.at}><time dateTime={item.at}>{item.at.replaceAll("-", ". ")}</time><span>{item.text}</span></li>)}</ul>
    </section> : null}

    {campaign ? <section className={styles.layer} data-showcase-layer="backers">
      <h2>{SHOWCASE_REWARD_TEXT.peopleTitle}</h2>
      <div data-showcase-people="">
        <p className={styles.text}>{SHOWCASE_REWARD_TEXT.people((campaign.backers + (state.pledge ? 1 : 0)).toLocaleString("ko-KR"))}</p>
      </div>
    </section> : null}

    <section className={styles.layer} data-showcase-layer="more"><div className={styles.menu}>
      <button type="button" className={styles.rowLink} aria-expanded={panel === "collab"} onClick={() => toggle("collab")} data-showcase-toggle="collab">협업 제안{state.collab ? " · 보냄" : ""}<ChevronRight size={18} strokeWidth={2} aria-hidden="true" /></button>
      {panel === "collab" ? <div className={styles.open} data-showcase-panel="collab">
        <p className={styles.small}>예시 사업이라 사장님께 전해지지 않아요</p>
        {statusAt === "panel" && status ? <p className={styles.status} role="status" data-showcase-panel-status="">{status}</p> : null}
        {state.collab ? <>
          <p className={styles.text}>{showcaseCollabLabel(state.collab)} 제안을 남겼어요</p>
          <div className={styles.actions}><button type="button" className={styles.textButton} onClick={() => act({ kind: "collab", collab: null }, () => "협업 제안을 거뒀어요", "panel")} data-showcase-action="collab-cancel">제안 거두기</button></div>
        </> : <>
          <div className={styles.pickRow} role="group" aria-label="협업 종류">
            {SHOWCASE_COLLAB_KINDS.map((kind) => <button key={kind.id} type="button" className={styles.textButton} aria-pressed={collab === kind.id} onClick={() => setCollab(kind.id)} data-showcase-collab={kind.id}>{kind.label}</button>)}
          </div>
          <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!collab} onClick={() => collab && act({ kind: "collab", collab }, () => "협업 제안을 남겼어요 · 예시라 실제로 전해지지는 않아요", "panel")} data-showcase-action="collab">제안 남기기</button>
        </>}
      </div> : null}
      <button type="button" className={styles.rowLink} aria-expanded={panel === "question"} onClick={() => toggle("question")} data-showcase-toggle="question">질문 남기기{state.questions.length ? ` · ${state.questions.length}` : ""}<ChevronRight size={18} strokeWidth={2} aria-hidden="true" /></button>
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
      {campaign && open && (state.pledge || !full) ? (state.pledge
        ? <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={() => actDock({ kind: "pledge", amount: null }, SHOWCASE_REWARD_TEXT.undone)} data-showcase-action="pledge-cancel"><span data-showcase-pledge="">{SHOWCASE_REWARD_TEXT.joined(won(state.pledge.amount))}</span> · {SHOWCASE_REWARD_TEXT.undo}</button>
        : <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!amount} onClick={() => { setDockStatus(""); setConfirming(true); }} data-showcase-action="pledge">{SHOWCASE_REWARD_TEXT.join(won(amount))}</button>)
        : start ? <Link href={start} className={explore.sheetStart} onClick={take} data-showcase-action="start" data-showcase-dock-start="">{HUB_TEXT.take}</Link> : null}
      <button type="button" className={styles.textButton} onClick={() => void share()} data-showcase-action="share">{HUB_TEXT.share}</button>
    </div>
    {profile ? <OwnerSheet business={business} stageLine={stageLine} onClose={() => setProfile(false)} /> : null}
    {confirming && campaign ? <RewardConfirm business={business} campaign={campaign} amount={amount} onClose={() => setConfirming(false)}
      onConfirm={async () => { const result = await act({ kind: "pledge", amount }, (next) => (next.pledge ? SHOWCASE_REWARD_TEXT.done(won(next.pledge.amount)) : "")); return result.ok ? { ok: true } : { ok: false, message: result.message }; }} /> : null}
  </div></SubScreen>;
}
