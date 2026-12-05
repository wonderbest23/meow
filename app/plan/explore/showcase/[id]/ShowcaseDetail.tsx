"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppButton } from "../../../../../components/app-button";
import { TextArea } from "../../../../../components/app-field";
import { StatusBadge } from "../../../../../components/status-badge";
import { EXPLORE_TASKS } from "../../../../../lib/explore/tasks";
import {
  SHOWCASE_COLLAB_KINDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_QUESTION_MAX,
  showcaseCategoryLabel, showcaseCollabLabel, showcaseCostLabel, showcaseRevenueLabel, showcaseStageLabel, showcaseStartHref,
  type ShowcaseBusiness, type ShowcaseCollabKind,
} from "../../../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository, showcaseRegularOpen, type ShowcaseReaction, type ShowcaseViewerState } from "../../../../../lib/explore/showcase-store";
import { SubScreen } from "../../../my/SubScreen";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import InvestPanel from "./InvestPanel";

/*
 * 사업 구경 상세 — 목업 사업 하나. 맨 위에 '예시로 만든 사업이에요'.
 * 행동(모두 이 기기에만 남는다 · 누르면 반드시 무엇이 바뀐다 — ui-rules '죽은 단추 없음')
 *   응원하기 · 관심 저장 · 단골 되기(아이디어 단계 제외) — 켜고 끄기(aria-pressed)
 *   이 사업처럼 시작하기 — 자율 채팅으로 사업 번호만(/plan/talk?showcase=<id>, 문장은 showcaseSentence)
 *   모의 조각투자(모집 중인 사업) · 협업 제안 · 질문 남기기 — 펼침(aria-expanded) 안에서
 * 틀 = 하위 화면(R-LAYOUT-3: ← 원 44 + 가운데 제목 · 탭 줄 없음, ← 는 둘러보기 목록으로). 주 단추 = 검정 알약 48 · 누름 단추 = 둘러보기 칩(lib/talk/measured-values-5.json).
 * 실측 대기(그대로): 펼침 단추 · 테두리 판(숫자 칸 · 펼친 판) · 안내 띠 · 한 일 알약 · '예시' 배지 · [제안 거두기]
 */
export const SHOWCASE_DETAIL_TITLE = "사업 구경";
export const SHOWCASE_BACK = { href: "/plan/explore#showcase", label: "둘러보기로 돌아가기" };
type Panel = "invest" | "collab" | "question" | null;
const EMPTY: ShowcaseViewerState = { cheered: false, saved: false, regular: false, invest: null, collab: null, questions: [] };

export default function ShowcaseDetail({ business }: { business: ShowcaseBusiness }) {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const [state, setState] = useState<ShowcaseViewerState>(EMPTY);
  const [cheers, setCheers] = useState(business.cheers);
  const [panel, setPanel] = useState<Panel>(null);
  const [status, setStatus] = useState("");
  const [collab, setCollab] = useState<ShowcaseCollabKind | null>(null);
  const [question, setQuestion] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    (async () => { const viewer = await repo.viewer(business.id); const count = await repo.cheers(business); if (live) { setState(viewer); setCheers(count); setNow(new Date()); } })();
    return () => { live = false; };
  }, [repo, business]);

  async function act(reaction: ShowcaseReaction, done: (next: ShowcaseViewerState) => string) {
    const result = await repo.react(business.id, reaction);
    if (!result.ok) { setStatus(result.message); return; }
    setState(result.state); setCheers(await repo.cheers(business)); setStatus(done(result.state));
  }
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));
  const start = showcaseStartHref(business.id);
  const did = business.did.map((id) => EXPLORE_TASKS.find((task) => task.id === id)?.title).filter(Boolean) as string[];

  return <SubScreen id="showcase" title={SHOWCASE_DETAIL_TITLE} tone="white" back={SHOWCASE_BACK}><div className={styles.detail} data-showcase-screen="">
    <p className={styles.banner} role="note" data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL} · 응원 · 질문 · 모의 투자는 이 기기에만 남아요</p>
    <div className={styles.title} data-showcase-detail={business.id}>
      <p className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · {showcaseStageLabel(business.stage)}</p>
      <h1>{business.name}</h1>
      <p className={styles.owner}>대표 {business.owner}(가명) · {business.line}</p>
    </div>
    <p className={styles.story}>{business.story}</p>
    <dl className={styles.dl}>
      <div><dt>시작 비용</dt><dd>{showcaseCostLabel(business.costBand)}</dd></div>
      <div><dt>한 달 매출</dt><dd>{showcaseRevenueLabel(business.revenue)}</dd></div>
      <div><dt>응원</dt><dd>{cheers.toLocaleString("ko-KR")}</dd></div>
      <div><dt>올린 날</dt><dd>{business.postedAt}</dd></div>
    </dl>
    <section className={styles.block}>
      <h2>오늘창업으로 한 일</h2>
      <ul className={styles.did}>{did.map((title) => <li key={title}>{title}</li>)}</ul>
    </section>
    <div className={styles.actions}>
      <button type="button" className={explore.chip} aria-pressed={state.cheered} onClick={() => act({ kind: "cheer" }, (next) => (next.cheered ? "응원했어요" : "응원을 거뒀어요"))} data-showcase-action="cheer">{state.cheered ? "응원했어요" : "응원하기"}</button>
      <button type="button" className={explore.chip} aria-pressed={state.saved} onClick={() => act({ kind: "save" }, (next) => (next.saved ? "저장했어요 · 둘러보기 '저장함'에서 다시 볼 수 있어요" : "저장을 뺐어요"))} data-showcase-action="save">{state.saved ? "저장됨" : "관심 저장"}</button>
      {showcaseRegularOpen(business) ? <button type="button" className={explore.chip} aria-pressed={state.regular} onClick={() => act({ kind: "regular" }, (next) => (next.regular ? "단골 관심을 표시했어요" : "단골 관심을 뺐어요"))} data-showcase-action="regular">{state.regular ? "단골이에요" : "단골 되기"}</button> : null}
    </div>
    {start ? <Link href={start} className={explore.sheetStart} data-showcase-action="start">이 사업처럼 시작하기 →</Link> : null}
    <p className={styles.status} role="status" data-showcase-status="">{status}</p>

    <div className={styles.toggles}>
      {business.campaign ? <>
        <AppButton variant="secondary" aria-expanded={panel === "invest"} onClick={() => toggle("invest")} data-showcase-toggle="invest">모의 조각투자{state.invest ? " · 참여함" : ""}</AppButton>
        {panel === "invest" ? <InvestPanel business={business} campaign={business.campaign} pledge={state.invest} now={now}
          onPledge={(amount) => act({ kind: "invest", amount }, (next) => (next.invest ? `${next.invest.amount.toLocaleString("ko-KR")}원 모의 투자했어요` : "모의 투자를 취소했어요"))} /> : null}
      </> : null}

      <AppButton variant="secondary" aria-expanded={panel === "collab"} onClick={() => toggle("collab")} data-showcase-toggle="collab">협업 제안{state.collab ? " · 보냄" : ""}</AppButton>
      {panel === "collab" ? <div className={styles.panel} data-showcase-panel="collab">
        <p className={styles.small}>예시 사업이라 사장님께 전해지지 않아요.</p>
        {state.collab ? <div className={styles.actions}>
          <p className={styles.status}>{showcaseCollabLabel(state.collab)} 제안을 남겼어요</p>
          <AppButton variant="secondary" size="small" onClick={() => act({ kind: "collab", collab: null }, () => "협업 제안을 거뒀어요")} data-showcase-action="collab-cancel">제안 거두기</AppButton>
        </div> : <>
          <div className={styles.pickRow} role="group" aria-label="협업 종류">
            {SHOWCASE_COLLAB_KINDS.map((kind) => <button key={kind.id} type="button" className={explore.chip} aria-pressed={collab === kind.id} onClick={() => setCollab(kind.id)} data-showcase-collab={kind.id}>{kind.label}</button>)}
          </div>
          <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!collab} onClick={() => collab && act({ kind: "collab", collab }, () => "협업 제안을 남겼어요")} data-showcase-action="collab">제안 남기기</button>
        </>}
      </div> : null}

      <AppButton variant="secondary" aria-expanded={panel === "question"} onClick={() => toggle("question")} data-showcase-toggle="question">질문 남기기{state.questions.length ? ` · ${state.questions.length}` : ""}</AppButton>
      {panel === "question" ? <div className={styles.panel} data-showcase-panel="question">
        <p className={styles.small}>예시 사업이라 답이 오지 않아요. 이 기기에만 남아요.</p>
        <TextArea aria-label="질문" value={question} maxLength={SHOWCASE_QUESTION_MAX} placeholder="궁금한 점을 적어 주세요" onChange={(event) => setQuestion(event.target.value)} data-showcase-question="" />
        <button type="button" className={`${explore.sheetStart} ${styles.press}`} disabled={!question.trim()} onClick={() => act({ kind: "question", text: question }, () => { setQuestion(""); return "질문을 남겼어요"; })} data-showcase-action="question">질문 남기기</button>
        {state.questions.length ? <ul className={styles.questions}>{state.questions.map((item) => <li key={item.at}>{item.text}</li>)}</ul> : null}
      </div> : null}
    </div>
    <StatusBadge tone="neutral">{SHOWCASE_EXAMPLE_LABEL}</StatusBadge>
  </div></SubScreen>;
}
