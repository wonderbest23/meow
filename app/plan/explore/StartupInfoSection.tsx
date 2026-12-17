"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useT } from "../../../lib/i18n/client";
import { dDay, filterNotices, kstToday, noticeFacets, type StartupNotice, type StartupPick } from "../../../lib/startup-info/domain";
import explore from "./explore.module.css";
import styles from "./startup-info.module.css";

/*
 * 찾아보기의 세 번째 보기 '창업 정보' — 정부 창업 지원사업 공고 목록(서버가 켜짐이라고 할 때만 탭 줄에 있다 — Explore.tsx).
 *   공고는 우리 서버 길(/api/explore/startup-info) 하나에서만 받는다 — 화면이 공공 API 를 직접 부르지 않는다(열쇠는 서버에만).
 *   바깥 글(제목 · 기관 · 요약)은 서버가 평문으로 고친 것을 글로만 그린다(HTML 로 그리지 않는다). 원문 링크는 https 일 때만, 새 창.
 *   자격은 우리가 판정하지 않는다 — 공고에 적힌 대상을 옮겨 적고, 맨 아래에 출처와 '원문에서 꼭 확인'을 밝힌다.
 *   모양: 이 화면의 칩(explore .chip) · 줄 사이 구분선 · 토큰 색. 글은 문구 표(lib/i18n — explore.startup.*).
 * 규칙 시험: scripts/startup-info.test.ts
 */
type Phase = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; notices: StartupNotice[]; sample: boolean };
type FilterId = keyof StartupPick;
const FILTERS: ReadonlyArray<{ id: FilterId; label: "explore.startup.filter.region" | "explore.startup.filter.field" | "explore.startup.filter.stage"; from: "regions" | "fields" | "stages" }> = [
  { id: "region", label: "explore.startup.filter.region", from: "regions" },
  { id: "field", label: "explore.startup.filter.field", from: "fields" },
  { id: "stage", label: "explore.startup.filter.stage", from: "stages" },
];
const PAGE = 30;
const SOON_DAYS = 7;

/** 링크는 화면에서도 한 번 더 — https 가 아니면 걸지 않는다 */
const safeHref = (url: unknown): string | undefined => (typeof url === "string" && /^https:\/\/[^\s]+$/.test(url) ? url : undefined);
const isNotice = (value: unknown): value is StartupNotice => {
  const row = value as Partial<StartupNotice> | null;
  return typeof row === "object" && row !== null && typeof row.id === "string" && typeof row.title === "string" && Array.isArray(row.stages);
};
const dots = (day: string) => day.replaceAll("-", ".");

export default function StartupInfoSection() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [tries, setTries] = useState(0);
  const [pick, setPick] = useState<StartupPick>({});
  const [shown, setShown] = useState(PAGE);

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
  const facets = useMemo(() => noticeFacets(notices ?? []), [notices]);
  const list = useMemo(() => filterNotices(notices ?? [], pick), [notices, pick]);
  const today = kstToday(new Date());
  const toggle = (id: FilterId, value: string) => { setPick((old) => ({ ...old, [id]: old[id] === value ? undefined : value })); setShown(PAGE); };
  const picked = Boolean(pick.region || pick.field || pick.stage);

  return <section className={styles.section} data-startup-section="" aria-labelledby="startup-info-title">
    <div className={styles.head}>
      <h2 id="startup-info-title">{t("explore.startup.title")}</h2>
      <p>{t("explore.startup.note")}</p>
      {phase.kind === "ready" && phase.sample ? <p className={styles.sample} data-startup-sample="">{t("explore.startup.sample")}</p> : null}
    </div>

    {phase.kind === "loading" ? <ul className={styles.list} role="status" aria-label={t("explore.startup.loading")} aria-busy="true" data-startup-loading="">
      {[0, 1, 2, 3].map((n) => <li key={n} className={styles.row} aria-hidden="true"><span className={styles.bone} data-size="s" /><span className={styles.bone} data-size="l" /><span className={styles.bone} data-size="m" /></li>)}
    </ul> : null}

    {phase.kind === "failed" ? <div className={styles.empty} role="alert" data-startup-failed="">
      <p>{t("explore.startup.failed")}</p>
      <button type="button" className={explore.chip} onClick={retry} data-startup-retry="">{t("explore.startup.retry")}</button>
    </div> : null}

    {notices !== null ? <>
      {FILTERS.map((filter) => (facets[filter.from].length > 1 ? <div key={filter.id} className={styles.chips} role="group" aria-label={t(filter.label)} data-startup-filter={filter.id}>
        <span className={styles.chipsLabel} aria-hidden="true">{t(filter.label)}</span>
        {facets[filter.from].map((value) => <button key={value} type="button" className={explore.chip} aria-pressed={pick[filter.id] === value} onClick={() => toggle(filter.id, value)} data-startup-chip={value}>{value}</button>)}
      </div> : null))}
      {list.length ? <>
        <p className={styles.count} data-startup-count={list.length}>{t("explore.startup.count", { n: list.length })}</p>
        <ul className={styles.list} data-startup-list="">{list.slice(0, shown).map((notice) => {
          const days = dDay(notice.endDate, today);
          const facts = [notice.org, notice.region, notice.field].filter(Boolean).join(" · ");
          const target = [notice.target, ...notice.stages].filter(Boolean).join(" · ");
          return <li key={notice.id} className={styles.row} data-startup-notice={notice.id} data-source={notice.source}>
            <p className={styles.when}>
              <span className={styles.dday} data-startup-dday={days ?? "none"} data-soon={days !== null && days <= SOON_DAYS ? "" : undefined}>{days === null ? t("explore.startup.noEnd") : days <= 0 ? t("explore.startup.today") : t("explore.startup.dday", { n: days })}</span>
              {notice.endDate ? <span>{t("explore.startup.until", { date: dots(notice.endDate) })}</span> : null}
            </p>
            <strong className={styles.title} data-startup-title="">{notice.title}</strong>
            {facts ? <p className={styles.facts}>{facts}</p> : null}
            {notice.summary ? <p className={styles.summary} data-startup-summary="">{notice.summary}</p> : null}
            {target ? <p className={styles.target}>{t("explore.startup.target", { text: target })}</p> : null}
            <a className={styles.link} target="_blank" rel="noopener noreferrer" href={safeHref(notice.url)} aria-label={t("explore.startup.openLabel", { title: notice.title })} data-startup-link="">{t("explore.startup.open")}<ExternalLink aria-hidden="true" /></a>
          </li>;
        })}</ul>
        {list.length > shown ? <button type="button" className={`${explore.chip} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-startup-more="">{t("explore.startup.more")}</button> : null}
      </> : <div className={styles.empty} data-startup-empty="">
        <p>{t(picked ? "explore.startup.emptyFiltered" : "explore.startup.empty")}</p>
        {picked ? <button type="button" className={explore.chip} onClick={() => setPick({})} data-startup-clear="">{t("explore.startup.clear")}</button> : null}
      </div>}
      <p className={styles.source} data-startup-source="">{t("explore.startup.source")}</p>
    </> : null}
  </section>;
}
