"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { AppButton } from "../../../../components/app-button";
import { StatusBadge } from "../../../../components/status-badge";
import { agentBoardHref } from "../../../../lib/agent/links";
import { BIZ_ADDRESS_LABEL, CONTRACT_LABEL, NEEDS_CHECK, cheapestFirst, checkedDay, officeAction, officeProfile, pickOffices, priceShort, shown, type OfficePick, type OfficeWhere } from "../../../../lib/agent/office-pick";
import { ABROAD_CAUTION, OFFICE_KIND_LABEL, OFFICES_CHECKED_AT, type OfficeOffer } from "../../../../lib/agent/offices";
import { findRecipe } from "../../../../lib/agent/recipes";
import { planDisplayName } from "../../../../lib/plan-builder/business-name";
import { sellsOnline } from "../../../../lib/agent/vault";
import { AgentFrame, AgentLoading, AgentMissing } from "../AgentFrame";
import base from "../agent.module.css";
import { useAgentPlan } from "../use-agent-plan";
import styles from "./offices.module.css";

/*
 * 사무실 주소 찾기 · 비교(/plan/agent/offices) — 사업자등록 주소로 쓸 곳을 사업 정보(업종 · 온라인 판매 여부 · 지역)에 맞춰 추린다.
 * 업체 표(lib/agent/offices.ts)는 공식 사이트에서 확인한 내용이고, 고르는 규칙(lib/agent/office-pick.ts)은 가격 순위가 아니라 조건이 맞는지다.
 * 서버 · AI 를 부르지 않는다. 단추는 업체 화면을 새 창으로 여는 것 하나 — 계약 · 결제는 손님이 그 화면에서 직접 한다(대신 채워 주는 것은 다음 조각).
 * 제휴가 아니다: 순위 · 광고 표시가 없고 '오늘창업과 제휴한 업체가 아니에요'를 늘 보인다. 확인하지 못한 값은 '확인 필요'.
 */
const WHERE: Array<{ value: OfficeWhere; label: string }> = [{ value: "kr", label: "한국" }, { value: "abroad", label: "해외" }];
const OFFERS: Record<OfficeWhere, Array<{ value: OfficeOffer; label: string }>> = {
  kr: [{ value: "address", label: "비상주 주소" }, { value: "seat", label: "공유 좌석" }],
  abroad: [{ value: "address", label: "가상 주소" }, { value: "incorp", label: "법인 설립" }],
};
/** 묶음 — 조건이 맞는 정도로 나누고 묶음 안은 낮은 가격순(lib/agent/office-pick.ts). 바로 신청할 수 없는 곳은 이름 옆 표 하나가 까닭을 말한다 */
const GROUPS: Array<{ fit: OfficePick["fit"]; title: string }> = [{ fit: "match", title: "신청 가능" }, { fit: "check", title: "확인 필요" }, { fit: "warn", title: "신청 제한" }];

function OfficeCard({ pick }: { pick: OfficePick }) {
  const { office } = pick;
  const action = officeAction(office);
  const facts = [CONTRACT_LABEL[office.verified ? office.contract : "unknown"], `${office.country === "KR" ? "사업자등록 주소" : "사업 주소"} ${BIZ_ADDRESS_LABEL[office.verified ? office.bizAddress : "unknown"]}`].filter((fact) => !fact.includes(NEEDS_CHECK));
  return <li><details className={styles.card} data-office={office.id} data-office-fit={pick.fit}>
    <summary className={styles.head}>
      <span className={styles.headText}>
        <span className={styles.name}><b>{office.name}</b>{pick.tag && <StatusBadge tone={pick.fit === "warn" ? "warning" : "neutral"}>{pick.tag}</StatusBadge>}</span>
        <span className={styles.price}>{priceShort(office)}</span>
        {facts.length > 0 && <span className={styles.facts}>{facts.join(" · ")}</span>}
      </span>
      <ChevronDown className={styles.fold} size={18} aria-hidden="true" />
    </summary>
    <div className={styles.body}>
      <dl className={styles.detail}>
        <div><dt>제공 내용</dt><dd>{office.product}</dd></div>
        <div><dt>종류 · 지역</dt><dd>{OFFICE_KIND_LABEL[office.kind]} · {shown(office.region)}</dd></div>
        <div><dt>가격</dt><dd>{shown(office.priceText)}</dd></div>
        <div><dt>최소 계약 · 보증금</dt><dd>{shown(office.minTerm)}</dd></div>
        <div><dt>제공 서류</dt><dd>{shown(office.documents)}</dd></div>
        <div><dt>제한 업종</dt><dd>{shown(office.blockedText)}</dd></div>
        {office.identity !== undefined && <div><dt>본인 확인</dt><dd>{shown(office.identity)}</dd></div>}
        {office.duration !== undefined && <div><dt>소요 기간</dt><dd>{shown(office.duration)}</dd></div>}
        {office.note && <div><dt>유의사항</dt><dd>{office.note}</dd></div>}
        <div><dt>확인일 · 출처</dt><dd>{checkedDay(office.checkedAt)}{office.verified ? " · 업체 공식 사이트" : " · 공식 사이트에서 확인하지 못했어요"}
          <span className={styles.sources}>{office.sources.map((url, index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">출처 {index + 1}</a>)}</span>
        </dd></div>
      </dl>
      {pick.warnings.length + pick.asks.length > 0 && <p className={styles.warn} role="note">{[...pick.warnings, ...pick.asks].join(" ")}</p>}
      <AppButton as="a" variant={action.kind === "apply" ? "primary" : "secondary"} className={styles.open} href={action.href} target="_blank" rel="noopener noreferrer" data-office-open={action.kind}>{action.label}<ExternalLink size={16} aria-hidden="true" /></AppButton>
      <small className={styles.own}>계약 · 결제는 업체 화면에서 직접 하셔야 해요</small>
    </div>
  </details></li>;
}

export default function AgentOffices() {
  const { plan, loaded, vault } = useAgentPlan();
  const [where, setWhere] = useState<OfficeWhere>("kr");
  const [offer, setOffer] = useState<OfficeOffer>("address");
  const online = useMemo(() => (plan ? sellsOnline(plan) : false), [plan]);
  const profile = useMemo(() => officeProfile(vault, online), [vault, online]);
  const picks = useMemo(() => pickOffices(profile, { where, offer, region: profile.region || undefined }), [profile, where, offer]);
  const recipe = findRecipe("office-search");
  const title = recipe?.title ?? "사무실 주소 찾기";
  if (!loaded) return <AgentLoading title={title} />;
  if (!plan) return <AgentFrame title={title}><AgentMissing title="사업을 찾지 못했어요" href="/plan?view=all" label="내 사업으로" /></AgentFrame>;
  const pickWhere = (value: OfficeWhere) => { setWhere(value); if (!OFFERS[value].some((item) => item.value === offer)) setOffer("address"); };
  return <AgentFrame title={title} subtitle={planDisplayName(plan)} backHref={agentBoardHref(plan.id)}>
    <div className={base.scroll}><div className={base.content}>
      <div className={styles.chips} role="group" aria-label="국가">
        {WHERE.map((item) => <AppButton key={item.value} variant={where === item.value ? "primary" : "secondary"} size="small" aria-pressed={where === item.value} onClick={() => pickWhere(item.value)} data-office-where={item.value}>{item.label}</AppButton>)}
      </div>
      <div className={styles.chips} role="group" aria-label="검색 조건">
        {OFFERS[where].map((item) => <AppButton key={item.value} variant={offer === item.value ? "primary" : "secondary"} size="small" aria-pressed={offer === item.value} onClick={() => setOffer(item.value)} data-office-offer={item.value}>{item.label}</AppButton>)}
      </div>
      {where === "abroad" && <p className={styles.caution} role="note">{ABROAD_CAUTION.text}
        <span className={styles.sources}>{ABROAD_CAUTION.sources.map((url, index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{index === 0 ? "금융감독원 안내" : "국세청 안내"}</a>)}</span></p>}
      {picks.length
        ? <div data-office-tags={profile.tags.join(" ")}>{GROUPS.map((group) => ({ ...group, rows: picks.filter((pick) => pick.fit === group.fit) })).filter((group) => group.rows.length).map((group) => <section key={group.fit} data-office-group={group.fit}>
          <h2 className={styles.group}>{group.title}{cheapestFirst(group.rows) && <span>낮은 가격순</span>}</h2>
          <ul className={styles.cards}>{group.rows.map((pick) => <OfficeCard key={pick.office.id} pick={pick} />)}</ul>
        </section>)}</div>
        : <p className={styles.none}>이 조건으로 확인한 업체가 아직 없어요.</p>}
      <p className={base.note}>가격과 조건은 {checkedDay(OFFICES_CHECKED_AT)}에 확인한 내용이에요. 계약 전에 업체 화면에서 다시 확인하세요.</p>
      <p className={base.note}>오늘창업과 제휴한 업체가 아니에요.</p>
    </div></div>
  </AgentFrame>;
}
