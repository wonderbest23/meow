"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useT } from "../../../lib/i18n/client";
import { noticeKeyChips, stageRange, type KeyChip, type StageRange, type WhoKind } from "../../../lib/startup-info/keypoint";
import { summaryParts } from "../../../lib/startup-info/highlight";
import { STARTUP_GROUPS, dDay, filterNotices, groupOf, kstToday, noticeFacets, noticeGroups, soonNotices, type StartupGroup, type StartupNotice, type StartupPick } from "../../../lib/startup-info/domain";
import { MATCH_VERDICTS, matchView, orderByMatch, profileIsEmpty, type MatchReason, type MatchResult, type MatchTrait, type MatchVerdict, type StartupProfile } from "../../../lib/startup-info/match";
import styles from "./startup-info.module.css";

/*
 * 찾아보기의 세 번째 보기 '창업 정보' — 정부 창업 지원사업 공고(서버가 켜짐이라고 할 때만 탭 줄에 있다 — Explore.tsx).
 *   공고는 우리 서버 길(/api/explore/startup-info) 하나에서만 받는다 — 화면이 공공 API 를 직접 부르지 않는다(열쇠는 서버에만).
 *   바깥 글(제목 · 기관 · 요약)은 서버가 평문으로 고친 것을 글로만 그린다(HTML 로 그리지 않는다). 원문 링크는 https 일 때만, 새 창.
 *   자격은 우리가 판정하지 않는다 — 맨 아래에 출처와 '원문에서 꼭 확인'을 밝힌다. 금액은 따로 뽑아 적지 않는다(틀릴 수 있다).
 * 모양(2026-12-25 나노바나나 3 시안 — lib/look/editorial.json): 신문의 마감표처럼. 왼쪽 큰 D-day, 오른쪽 제목 · 누가 · 어디. 상자 · 배지 · 형광펜 · 그림 네모 없음.
 *   고르기 한 줄 지역 · 분야 · 단계(네이티브 select) + 초기화
 *   오늘 마감 · 곧 마감돼요  D-7 이내 가장 급한 1~3건은 크게(없으면 묶음을 그리지 않는다) · 그 아래 '접수 중인 공고'(겹치지 않는다)
 * 내 조건(2026-12-18) — '내게 맞추기'(FitSheet)에서 고른 것을 받는다(use-taste.ts — 이 기기에만). 서버로 보내지 않는다(공고 목록 길은 몸 · 쿼리 없이 그대로).
 *   조건이 비었으면 목록 · 순서 그대로. 넣었으면 판정(맞아요 → 확인 필요 → 조건 다름)으로 가르고, 판정 단추 셋으로 하나만 볼 수 있다. 이유는 쉬운 한 문장 두 개까지.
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
const PAGE = 30;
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
  const group = groupOf(notice.field);
  const facts = [notice.org, notice.region, range ? rangeText(range, t) : ""].filter(Boolean).join(" · ");
  const who = noticeKeyChips(notice).map((chip) => chipText(chip, t)).join(" · ");
  return <li className={styles.card} data-hero={hero ? "" : undefined} data-startup-card="" data-startup-notice={notice.id} data-source={notice.source}>
    <a className={styles.cardLink} target="_blank" rel="noopener noreferrer" href={safeHref(notice.url)} aria-label={t("explore.startup.openLabel", { title: notice.title })} data-startup-link="">
      <span className={styles.day} data-startup-dday={days ?? "none"}>
        <b>{days === null ? t("explore.startup.noEndShort") : days <= 0 ? t("explore.startup.dayToday") : t("explore.startup.dday", { n: days })}</b>
        {notice.endDate ? <small>{dots(notice.endDate).slice(5)}</small> : null}
      </span>
      <span className={styles.cardMain}>
        <strong className={styles.title} data-startup-title="">{notice.title}</strong>
        {match ? <span className={styles.verdict} data-verdict={match.verdict} data-startup-verdict={match.verdict}><b>{t(`explore.startup.match.verdict.${match.verdict}`)}</b><span data-startup-why="">{match.reasons.slice(0, 2).map((reason) => reasonText(reason, notice, t)).join(" · ")}</span></span> : null}
        {who ? <span className={styles.who} data-startup-keyrow="">{who}</span> : null}
        {hero && notice.summary ? <span className={styles.summary} data-startup-summary="">{summaryParts(notice.summary).map((part, index) => (part.key ? <b key={index}>{part.text}</b> : part.text))}</span> : null}
        <span className={styles.facts} data-startup-group={group}>{[t(`explore.startup.group.${group}`), facts].filter(Boolean).join(" · ")}</span>
      </span>
    </a>
  </li>;
}

export default function StartupInfoSection({ profile, onFit }: { profile: StartupProfile; onFit(): void }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState<StartupPick>({});
  const [shown, setShown] = useState(PAGE);
  const [only, setOnly] = useState<MatchVerdict | null>(null);

  // 조건이 바뀌면 처음부터 — 판정 하나만 보던 것은 조건이 비었을 때 푼다
  useEffect(() => { setShown(PAGE); if (profileIsEmpty(profile)) setOnly(null); }, [profile]);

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
    <h2 id="startup-info-title" className={styles.hidden}>{t("explore.startup.title")}</h2>
    {phase.kind === "ready" && phase.sample ? <p className={styles.sample} data-startup-sample="">{t("explore.startup.sample")}</p> : null}

    {phase.kind === "loading" ? <ul className={styles.list} role="status" aria-label={t("explore.startup.loading")} aria-busy="true" data-startup-loading="">
      {[0, 1, 2].map((n) => <li key={n} className={styles.card} aria-hidden="true"><span className={styles.bone} data-size="s" /><span className={styles.bones}><span className={styles.bone} data-size="l" /><span className={styles.bone} data-size="m" /></span></li>)}
    </ul> : null}

    {phase.kind === "failed" ? <div className={styles.empty} role="alert" data-startup-failed="">
      <p>{t("explore.startup.failed")}</p>
      <button type="button" className={styles.action} onClick={retry} data-startup-retry="">{t("explore.startup.retry")}</button>
    </div> : null}

    {notices !== null ? <>
      <div className={styles.filters} data-startup-filters="">
        {FILTERS.map((filter) => {
          const value = pick[filter.id] ?? "";
          const now = options[filter.id].find((option) => option.value === value);
          return options[filter.id].length ? <label key={filter.id} className={styles.filter} data-on={now ? "" : undefined} data-startup-filter={filter.id}>
            <span aria-hidden="true">{now ? now.text : t(filter.label)}</span><ChevronDown aria-hidden="true" />
            <select aria-label={t(filter.label)} value={now ? value : ""} onChange={(event) => choose(filter.id, event.target.value)}>
              <option value="">{t("explore.startup.filter.any")}</option>
              {options[filter.id].map((option) => <option key={option.value} value={option.value}>{option.text}</option>)}
            </select>
          </label> : null;
        })}
        {picked ? <button type="button" className={styles.reset} onClick={reset} data-startup-reset="">{t("explore.startup.reset")}</button> : null}
      </div>

      {matched ? <div className={styles.match} data-startup-match="on">
        <p className={styles.matchFacts}>{profileFacts(profile, t)}</p>
        <button type="button" className={styles.matchEdit} onClick={onFit} data-startup-match-edit="">{t("explore.startup.match.edit")}</button>
        <p className={styles.matchNote}>{t("explore.startup.match.confirm")}</p>
      </div> : null}

      {matched && view ? <div className={styles.verdicts} role="group" aria-label={t("explore.startup.match.chips")} data-startup-verdicts="" data-startup-count={visible.length}>
        {MATCH_VERDICTS.map((verdict) => <button key={verdict} type="button" className={styles.verdictChip} data-verdict={verdict} aria-pressed={view.active === verdict} disabled={matched[verdict].length === 0} onClick={() => pickVerdict(verdict)} data-startup-verdict-chip={verdict}>
          {t(`explore.startup.match.chip.${verdict}`)} <b>{matched[verdict].length}</b>
        </button>)}
      </div> : null}

      {visible.length ? <>
        {matched ? null : <p className={styles.count} data-startup-count={visible.length}>{t("explore.startup.count", { n: visible.length })}</p>}
        {matched ? <ul className={styles.list} aria-label={t("explore.startup.match.title")} data-startup-list="matched">{visible.slice(0, shown).map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero={soonIds.has(notice.id)} match={matched.results.get(notice.id)} t={t} />)}</ul> : null}
        {!matched && soon.length ? <>
          <h3 className={styles.sub} id="startup-info-soon">{t(soon.every((notice) => dDay(notice.endDate, today) === 0) ? "explore.startup.today" : "explore.startup.soonTitle")}</h3>
          <ul className={styles.list} aria-labelledby="startup-info-soon" data-startup-soon="">{soon.map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero t={t} />)}</ul>
        </> : null}
        {!matched && rest.length ? <>
          <h3 className={styles.sub} id="startup-info-open">{t("explore.startup.openTitle")}</h3>
          <ul className={styles.list} aria-labelledby="startup-info-open" data-startup-list="">{rest.slice(0, shown).map((notice) => <NoticeCard key={notice.id} notice={notice} today={today} hero={false} t={t} />)}</ul>
        </> : null}
        {paged.length > shown ? <button type="button" className={styles.action} onClick={() => setShown(shown + PAGE)} data-startup-more="">{t("explore.startup.more")}</button> : null}
      </> : <div className={styles.empty} data-startup-empty="">
        <p>{t(picked ? "explore.startup.emptyFiltered" : matched && list.length ? "explore.startup.match.emptyFit" : "explore.startup.empty")}</p>
      </div>}

      <p className={styles.source} data-startup-source="">{t("explore.startup.source")}</p>
    </> : null}
  </section>;
}
