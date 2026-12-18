"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Banknote, Briefcase, Building2, ChevronDown, FlaskConical, Globe, GraduationCap, LayoutGrid, SlidersHorizontal, Users, type LucideIcon } from "lucide-react";
import { useT } from "../../../lib/i18n/client";
import { summaryParts } from "../../../lib/startup-info/highlight";
import { noticeKeyChips, stageRange, type KeyChip, type StageRange, type WhoKind } from "../../../lib/startup-info/keypoint";
import { STARTUP_GROUPS, dDay, filterNotices, groupOf, kstToday, noticeFacets, noticeGroups, soonNotices, type StartupGroup, type StartupNotice, type StartupPick } from "../../../lib/startup-info/domain";
import { MATCH_VERDICTS, STARTUP_PROFILE_STORAGE_KEY, matchView, orderByMatch, parseStartupProfile, profileIsEmpty, type MatchReason, type MatchResult, type MatchTrait, type MatchVerdict, type StartupProfile } from "../../../lib/startup-info/match";
import StartupMatchProfile from "./StartupMatchProfile";
import explore from "./explore.module.css";
import styles from "./startup-info.module.css";

/*
 * 찾아보기의 세 번째 보기 '창업 정보' — 정부 창업 지원사업 공고(서버가 켜짐이라고 할 때만 탭 줄에 있다 — Explore.tsx).
 *   공고는 우리 서버 길(/api/explore/startup-info) 하나에서만 받는다 — 화면이 공공 API 를 직접 부르지 않는다(열쇠는 서버에만).
 *   바깥 글(제목 · 기관 · 요약)은 서버가 평문으로 고친 것을 글로만 그린다(HTML 로 그리지 않는다). 원문 링크는 https 일 때만, 새 창.
 *   자격은 우리가 판정하지 않는다 — 맨 아래에 출처와 '원문에서 꼭 확인'을 밝힌다. 금액은 따로 뽑아 적지 않는다(틀릴 수 있다).
 * 모양(2026-12-17 다시 디자인 — 시안 A 마감 임박 강조 + B 분야 타일 · 카드)
 *   필터 한 줄   고르는 단추 셋(지역 · 분야 · 단계 — 네이티브 select 를 알약 모양으로 입힘) + 초기화. 옆으로 민다
 *   분야 타일    받은 공고에 실제 있는 큰 묶음만(아이콘 + 이름). 누르면 그 묶음으로 거르고 다시 누르면 풀린다 — 분야 단추와 같은 값
 *   곧 마감돼요  D-7 이내 가장 급한 1~3건을 파란 기운 큰 카드로(없으면 묶음을 그리지 않는다) · 그 아래 '접수 중인 공고' 카드(겹치지 않는다)
 * 내 조건(2026-12-18) — 손님이 직접 넣은 조건(lib/startup-info/match.ts)을 이 기기(localStorage)에만 둔다. 서버로 보내지 않는다(공고 목록 길은 몸 · 쿼리 없이 그대로).
 *   조건이 비었으면 아무것도 바뀌지 않는다(목록 · 순서 · 카드 그대로, '내 조건 넣기' 단추 하나만).
 *   조건이 있으면 맞아요 → 조건 확인 필요 순서(각자 마감순) · 카드마다 작은 표 + 몇 낱말 이유 · '원문에서 꼭 확인' 한 줄.
 * 한 번 눌러 고르기(2026-12-18 사장님 "버튼 하나로 클릭 한 번으로 체크 선별")
 *   조건은 고르는 순간 바로 저장 · 다시 가른다(저장 단추 없음, 칸은 열린 채). 목록 위 단추 셋 [맞아요 N] [확인 필요 N] [조건 다름 N] —
 *   누르면 그 판정만, 다시 누르면 기본(맞아요 → 확인 필요). 0건 단추는 보이되 눌리지 않는다(lib/startup-info/match.ts matchView).
 * 카드 — 맨 앞 분야 표(타일과 같은 아이콘 + 묶음 이름) · 제목 바로 아래 '핵심' 칩 셋까지(금액 · 혜택 종류 · 누가 — lib/startup-info/keypoint.ts, 노란 형광펜은 이 칩에만)
 *   · 요약의 금액 · 비율 · 수와 혜택 낱말은 노란 형광펜(lib/startup-info/highlight.ts summaryParts) · 창업 기간은 범위 하나(stageRange).
 * 조건이 있으면 목록 하나 — 맞아요(마감순) → 확인 필요(마감순). '곧 마감돼요 / 접수 중인 공고' 두 묶음은 조건이 없을 때만(임박 카드는 파란 기운 그대로)(2026-12-19).
 *   이유는 쉬운 한 문장 두 개까지.
 *   규칙 시험: scripts/rule-startup-highlight.test.ts · scripts/rule-startup-useful.test.ts
 * 글은 문구 표(lib/i18n — explore.startup.*). 규칙 시험: scripts/startup-info.test.ts
 */
type Phase = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; notices: StartupNotice[]; sample: boolean };
type FilterId = "region" | "group" | "stage";
const FILTERS: ReadonlyArray<{ id: FilterId; label: "explore.startup.filter.region" | "explore.startup.filter.field" | "explore.startup.filter.stage" }> = [
  { id: "region", label: "explore.startup.filter.region" },
  { id: "group", label: "explore.startup.filter.field" },
  { id: "stage", label: "explore.startup.filter.stage" },
];
const GROUP_ICON: Record<StartupGroup, LucideIcon> = { funding: Banknote, space: Building2, learn: GraduationCap, tech: FlaskConical, market: Globe, people: Users, manage: Briefcase, etc: LayoutGrid };
const PAGE = 30;
const WARN_DAYS = 3;
type T = ReturnType<typeof useT>;

/** 링크는 화면에서도 한 번 더 — https 가 아니면 걸지 않는다 */
const safeHref = (url: unknown): string | undefined => (typeof url === "string" && /^https:\/\/[^\s]+$/.test(url) ? url : undefined);
const isNotice = (value: unknown): value is StartupNotice => {
  const row = value as Partial<StartupNotice> | null;
  return typeof row === "object" && row !== null && typeof row.id === "string" && typeof row.title === "string" && Array.isArray(row.stages);
};
const isGroup = (value: string): value is StartupGroup => (STARTUP_GROUPS as readonly string[]).includes(value);
const dots = (day: string) => day.replaceAll("-", ".");

/** 창업 기간 범위 → 한 마디("예비~창업 10년 미만" · "창업 7년 이내") */
function rangeText(range: StageRange, t: T): string {
  const end = range.inclusive ? "Within" : "Under";
  if (range.years === null) return t("explore.startup.stageRange.pre");
  return range.pre ? t(`explore.startup.stageRange.pre${end}`, { n: range.years }) : t(`explore.startup.stageRange.${range.inclusive ? "within" : "under"}`, { n: range.years });
}
/** 핵심 칩 하나 → 글 */
function chipText(chip: KeyChip, t: T): string {
  return "id" in chip ? t(`explore.startup.who.${chip.id}`) : chip.text;
}
/** 이유 하나 → 쉬운 한 문장(문구 표) */
function reasonText(reason: MatchReason, notice: StartupNotice, t: T): string {
  const two = reason.tone === "ok" ? "Ok" : "Check";
  const range = stageRange(notice);
  switch (reason.code) {
    case "region": return t(`explore.startup.match.why.region${reason.tone === "ok" ? "Ok" : reason.tone === "out" ? "Out" : "Check"}`, { region: reason.value ?? "" });
    case "stage": return reason.tone === "out" && range ? t("explore.startup.match.why.stageOut", { range: rangeText(range, t) }) : t(`explore.startup.match.why.stage${reason.tone === "ok" ? "Ok" : "Check"}`);
    case "trait": return t(`explore.startup.match.why.trait${two}`, { trait: t(`explore.startup.match.trait.${reason.value as MatchTrait}`) });
    case "small": return t(`explore.startup.match.why.small${two}`);
    case "corp": return t(`explore.startup.match.why.corp${two}`);
    case "age": return t(`explore.startup.match.why.age${two}`);
    case "industry": return t(`explore.startup.match.why.industry${two}`);
    case "who": return t("explore.startup.match.why.whoCheck", { who: t(`explore.startup.who.${reason.value as WhoKind}`) });
    case "business": return t("explore.startup.match.why.business");
    case "institution": return t("explore.startup.match.why.institution");
    case "operator": return t("explore.startup.match.why.operator");
    default: return t("explore.startup.match.why.none");
  }
}
/** 조건 한 줄 요약(고른 것만) */
function profileFacts(profile: StartupProfile, t: T): string {
  return [
    profile.region, profile.stage ? t(`explore.startup.match.stage.${profile.stage}`) : "", profile.age !== undefined ? t("explore.startup.match.age", { n: profile.age }) : "",
    profile.industry ? t(`explore.startup.match.industry.${profile.industry}`) : "", profile.entity ? t(`explore.startup.match.entity.${profile.entity}`) : "", profile.small ? t(`explore.startup.match.small.${profile.small}`) : "",
    ...(profile.traits ?? []).map((trait) => t(`explore.startup.match.trait.${trait}`)),
  ].filter(Boolean).join(" · ");
}

function NoticeCard({ notice, today, hero, match, t }: { notice: StartupNotice; today: string; hero: boolean; match?: MatchResult; t: T }) {
  const days = dDay(notice.endDate, today);
  const range = stageRange(notice);
  const facts = [notice.org, notice.region, range ? rangeText(range, t) : ""].filter(Boolean).join(" · ");
  const chips = noticeKeyChips(notice);
  const tone = days === null ? "plain" : days <= WARN_DAYS ? "warn" : "blue";
  const group = groupOf(notice.field);
  const Icon = GROUP_ICON[group];
  return <li className={styles.card} data-hero={hero ? "" : undefined} data-startup-card="" data-startup-notice={notice.id} data-source={notice.source}>
    <p className={styles.top}>
      <span className={styles.category} data-startup-group={group}><Icon aria-hidden="true" />{t(`explore.startup.group.${group}`)}{group === "etc" && notice.field ? <span className={styles.categoryField}>{notice.field}</span> : null}</span>
      <span className={styles.badge} data-tone={tone} data-startup-dday={days ?? "none"}>{days === null ? t("explore.startup.noEnd") : days <= 0 ? t("explore.startup.today") : t("explore.startup.dday", { n: days })}</span>
      {match ? <span className={styles.verdict} data-verdict={match.verdict} data-startup-verdict={match.verdict}>{t(`explore.startup.match.verdict.${match.verdict}`)}</span> : null}
    </p>
    <strong className={styles.title} data-startup-title="">{notice.title}</strong>
    {chips.length ? <p className={styles.keyRow} data-startup-keyrow="" aria-label={t("explore.startup.key")}>{chips.map((chip) => <mark key={chip.kind} className={styles.keyChip} data-startup-key-chip={chip.kind}>{chipText(chip, t)}</mark>)}</p> : null}
    {match ? <p className={styles.why} data-startup-why="">{match.reasons.slice(0, 2).map((reason) => reasonText(reason, notice, t)).join(" · ")}</p> : null}
    {facts ? <p className={styles.facts}>{facts}</p> : null}
    {notice.summary ? <p className={styles.summary} data-startup-summary="">{summaryParts(notice.summary).map((part, index) => (part.key ? <mark key={index} className={styles.mark} data-startup-key="">{part.text}</mark> : part.text))}</p> : null}
    <p className={styles.foot}>
      <span className={styles.until}>{notice.endDate ? t("explore.startup.until", { date: dots(notice.endDate) }) : null}</span>
      <a className={styles.link} target="_blank" rel="noopener noreferrer" href={safeHref(notice.url)} aria-label={t("explore.startup.openLabel", { title: notice.title })} data-startup-link="">{t("explore.startup.open")}<ArrowRight aria-hidden="true" /></a>
    </p>
  </li>;
}

export default function StartupInfoSection() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState<StartupPick>({});
  const [shown, setShown] = useState(PAGE);
  const [profile, setProfile] = useState<StartupProfile>({});
  const [editing, setEditing] = useState(false);
  const [only, setOnly] = useState<MatchVerdict | null>(null);

  useEffect(() => {
    try { const raw = window.localStorage.getItem(STARTUP_PROFILE_STORAGE_KEY); if (raw) setProfile(parseStartupProfile(JSON.parse(raw))); } catch { /* 못 읽으면 빈 조건 */ }
  }, []);
  /* 고르는 순간 바로 — 저장하고 다시 가른다. 칸은 닫지 않는다(손님이 이어서 고른다) */
  const applyProfile = useCallback((next: StartupProfile) => {
    const clean = parseStartupProfile(next);
    setProfile(clean); setShown(PAGE);
    if (profileIsEmpty(clean)) setOnly(null);
    try {
      if (profileIsEmpty(clean)) window.localStorage.removeItem(STARTUP_PROFILE_STORAGE_KEY);
      else window.localStorage.setItem(STARTUP_PROFILE_STORAGE_KEY, JSON.stringify(clean));
    } catch { /* 저장이 막힌 브라우저 — 이번 화면에서만 쓴다 */ }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const response = await fetch("/api/explore/startup-info", { credentials: "same-origin", cache: "no-store" });
        const body = await response.json().catch(() => null) as { available?: unknown; notices?: unknown; sample?: unknown } | null;
        if (!alive) return;
        if (!response.ok || body?.available !== true || !Array.isArray(body.notices)) { setPhase({ kind: "failed" }); return; }
        setPhase({ kind: "ready", notices: body.notices.filter(isNotice), sample: body.sample === true });
      } catch { if (alive) setPhase({ kind: "failed" }); }
    })();
    return () => { alive = false; };
  }, [tries]);

  const retry = useCallback(() => { setPhase({ kind: "loading" }); setTries((n) => n + 1); }, []);
  const notices = phase.kind === "ready" ? phase.notices : null;
  const today = kstToday(new Date());
  const facets = useMemo(() => noticeFacets(notices ?? []), [notices]);
  const groups = useMemo(() => noticeGroups(notices ?? []), [notices]);
  const list = useMemo(() => filterNotices(notices ?? [], pick), [notices, pick]);
  const matched = useMemo(() => (profileIsEmpty(profile) ? null : orderByMatch(list, profile)), [list, profile]);
  const view = useMemo(() => (matched ? matchView(matched, only) : null), [matched, only]);
  const visible = view ? view.notices : list;
  const { soon, rest } = useMemo(() => soonNotices(visible, today), [visible, today]);
  const soonIds = useMemo(() => new Set(soon.map((notice) => notice.id)), [soon]);
  const paged = matched ? visible : rest;
  const groupName = (group: StartupGroup) => t(`explore.startup.group.${group}`);
  const options: Record<FilterId, ReadonlyArray<{ value: string; text: string }>> = {
    region: facets.regions.map((value) => ({ value, text: value })),
    group: groups.map((value) => ({ value, text: groupName(value) })),
    stage: facets.stages.map((value) => ({ value, text: value })),
  };
  const choose = (id: FilterId, value: string) => {
    setPick((old) => (id === "group" ? { ...old, group: isGroup(value) ? value : undefined } : { ...old, [id]: value || undefined }));
    setShown(PAGE);
  };
  const reset = () => { setPick({}); setShown(PAGE); };
  const pickVerdict = (verdict: MatchVerdict) => { setOnly(view?.active === verdict ? null : verdict); setShown(PAGE); };
  const picked = Boolean(pick.region || pick.group || pick.stage);

  return <section className={styles.section} data-startup-section="" aria-labelledby="startup-info-title">
    <div className={styles.head}>
      <h2 id="startup-info-title">{t("explore.startup.title")}</h2>
      <p>{t("explore.startup.note")}</p>
      {phase.kind === "ready" && phase.sample ? <p className={styles.sample} data-startup-sample="">{t("explore.startup.sample")}</p> : null}
    </div>

    {phase.kind === "loading" ? <ul className={styles.list} role="status" aria-label={t("explore.startup.loading")} aria-busy="true" data-startup-loading="">
      {[0, 1, 2].map((n) => <li key={n} className={styles.card} aria-hidden="true"><span className={styles.bone} data-size="s" /><span className={styles.bone} data-size="l" /><span className={styles.bone} data-size="m" /><span className={styles.bone} data-size="l" /></li>)}
    </ul> : null}

    {phase.kind === "failed" ? <div className={styles.empty} role="alert" data-startup-failed="">
      <p>{t("explore.startup.failed")}</p>
      <button type="button" className={explore.chip} onClick={retry} data-startup-retry="">{t("explore.startup.retry")}</button>
    </div> : null}

    {notices !== null ? <>
      <div className={styles.filters} data-startup-filters="">
        {FILTERS.map((filter) => {
          const value = pick[filter.id] ?? "";
          const now = options[filter.id].find((option) => option.value === value);
          return options[filter.id].length ? <label key={filter.id} className={styles.filter} data-on={now ? "" : undefined} data-startup-filter={filter.id}>
            <span className={styles.pill} aria-hidden="true">{now ? now.text : t(filter.label)}<ChevronDown /></span>
            <select aria-label={t(filter.label)} value={now ? value : ""} onChange={(event) => choose(filter.id, event.target.value)}>
              <option value="">{t("explore.startup.filter.any")}</option>
              {options[filter.id].map((option) => <option key={option.value} value={option.value}>{option.text}</option>)}
            </select>
          </label> : null;
        })}
        {picked ? <button type="button" className={styles.reset} onClick={reset} data-startup-reset="">{t("explore.startup.reset")}</button> : null}
      </div>

      {groups.length > 1 ? <div className={styles.tiles} role="group" aria-label={t("explore.startup.groups")} data-many={groups.length > 4 ? "" : undefined} data-startup-tiles="">
        {groups.map((group) => {
          const Icon = GROUP_ICON[group];
          return <button key={group} type="button" className={styles.tile} aria-pressed={pick.group === group} onClick={() => choose("group", pick.group === group ? "" : group)} data-startup-tile={group}>
            <span className={styles.tileIcon} aria-hidden="true"><Icon /></span>
            <span className={styles.tileName}>{groupName(group)}</span>
          </button>;
        })}
      </div> : null}

      <div className={styles.match} data-startup-match={matched ? "on" : "off"}>
        {editing ? <StartupMatchProfile profile={profile} onChange={applyProfile} onClose={() => setEditing(false)} t={t} />
          : matched ? <>
            <p className={styles.matchHead}>
              <strong>{t("explore.startup.match.title")}</strong>
              <button type="button" className={styles.matchEdit} onClick={() => setEditing(true)} data-startup-match-open="">{t("explore.startup.match.edit")}</button>
            </p>
            <p className={styles.matchFacts}>{profileFacts(profile, t)}</p>
            <p className={styles.matchNote}>{t("explore.startup.match.confirm")}</p>
          </>
            : <button type="button" className={styles.matchOpen} onClick={() => setEditing(true)} data-startup-match-open=""><SlidersHorizontal aria-hidden="true" />{t("explore.startup.match.open")}</button>}
      </div>

      {matched && view ? <div className={styles.verdicts} role="group" aria-label={t("explore.startup.match.chips")} data-startup-verdicts="" data-startup-count={visible.length}>
        {MATCH_VERDICTS.map((verdict) => <button key={verdict} type="button" className={styles.verdictChip} data-verdict={verdict} aria-pressed={view.active === verdict} disabled={matched[verdict].length === 0} onClick={() => pickVerdict(verdict)} data-startup-verdict-chip={verdict}>
          {t(`explore.startup.match.chip.${verdict}`)}<span className={styles.verdictCount}>{matched[verdict].length}</span>
        </button>)}
      </div> : null}

      {visible.length ? <>
        {matched ? null : <p className={styles.count} data-startup-count={visible.length}>{t("explore.startup.count", { n: visible.length })}</p>}
        {matched ? <ul className={styles.list} aria-label={t("explore.startup.match.title")} data-startup-list="matched">{visible.slice(0, shown).map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero={soonIds.has(notice.id)} match={matched.results.get(notice.id)} t={t} />)}</ul> : null}
        {!matched && soon.length ? <>
          <h3 className={styles.sub} id="startup-info-soon">{t("explore.startup.soonTitle")}</h3>
          <ul className={styles.list} aria-labelledby="startup-info-soon" data-startup-soon="">{soon.map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero t={t} />)}</ul>
        </> : null}
        {!matched && rest.length ? <>
          <h3 className={styles.sub} id="startup-info-open">{t("explore.startup.openTitle")}</h3>
          <ul className={styles.list} aria-labelledby="startup-info-open" data-startup-list="">{rest.slice(0, shown).map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero={false} t={t} />)}</ul>
        </> : null}
        {paged.length > shown ? <button type="button" className={`${explore.chip} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-startup-more="">{t("explore.startup.more")}</button> : null}
      </> : <div className={styles.empty} data-startup-empty="">
        <p>{t(picked ? "explore.startup.emptyFiltered" : matched && list.length ? "explore.startup.match.emptyFit" : "explore.startup.empty")}</p>
      </div>}

      <p className={styles.source} data-startup-source="">{t("explore.startup.source")}</p>
    </> : null}
  </section>;
}
