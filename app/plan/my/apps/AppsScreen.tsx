"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Lock, Plus, Search } from "lucide-react";
import { ALL, APPS_TITLE, CONNECT_DRAFT_KEY, CONNECT_DRAFT_TAIL, TALK_CONNECT_PARAM, appGroups, appHref, appPills, appsLookVars, connectDraft, connectedApps, searchApps, type AppFilter, type AppItem } from "../../../../lib/connect/apps";
import { AppTile } from "./AppTile";
import { IntegrationsSection } from "./IntegrationsSection";
import type { IntegrationView } from "../../../../lib/integrations/service";
import styles from "./apps.module.css";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import { PhoneVaultLine } from "../../../../components/phone-vault-sheet";
import { VaultAccessLine } from "../../../../components/vault-access-line";
import { appsBackOf, type AppsBack } from "../../../../lib/connect/apps-entry";

/*
 * 앱 · 서비스 연결 한 화면(참고 앱 12-12-a 구조) — 값은 lib/connect/apps-measured.json 의 CSS 변수(appsLookVars)와 새 모양 값(lib/look/sub-v2-apps.json → apps.module.css 의 .v2).
 * 새 모양(사장님 2026-12-16 2차 시안): 검색 칸은 머리줄 바로 아래 · 안내는 옅은 파란 띠 · 분류 묶음은 세 칸 타일(앱 칸 + 아래 이름, 설명은 연결 상세 '할 수 있는 일'에). 규칙 시험: scripts/rule-sub-v2-apps.test.ts
 *   + (머리줄)         검색 칸에 바로 쓸 수 있게(03 사실: [연결 추가] → 검색)
 *   보안 안내 상자      누르면 개인정보 · 보안 안내(대입: 금고 로그인 카드 아래 안내 상자를 누르면 설명이 열린다 — 12-10)
 *   '연결됨' 한 줄      연결한 앱 원이 겹쳐 보이고 › → 연결한 것만 보기(대입: 분류를 고른 것과 같은 모양)
 *   '전체 보기 ›'       그 분류 알약을 고른 것과 같다
 *   검색               머리줄 아래 칸. 치는 대로 이름 · 설명에서 찾고(찾는 동안은 줄 모양), 없으면 '○○ 연결 추가' 줄 → 대화 입력창 초안(보내지 않는다)
 *   금고 두 줄         보안 안내 상자 바로 아래, 기본 보기(찾는 중 아님 · 전체)에서만 — 휴대폰 금고(components/phone-vault-sheet.tsx · 알림의 옮기기 번호 transferId) ·
 *                      서버 금고 접근(components/vault-access-line.tsx). 스위치가 꺼져 상태를 못 받으면 두 줄 모두 스스로 그리지 않는다
 *   ←                  대화 카드에서 왔으면 그 대화 → 사업 번호가 있으면 그 사업의 실행판 → 아니면 내 설정(lib/connect/apps-entry.ts)
 * 옛 실행판 연결 목록 주소는 이 화면으로 보내기만 한다(lib/connect/apps-entry.ts appsRedirectHref). 규칙 시험: scripts/rule-apps-one-screen.test.ts
 */
type View = AppFilter | "connected";
const DONE = "연결됨";

export function AppsScreen({ items, focusSearch, integrations = null, openIntegration = null, back = appsBackOf({}), transferId = null }: { items: ReadonlyArray<AppItem>; focusSearch: boolean; integrations?: { items: IntegrationView[]; send: boolean; signLink?: boolean } | null; openIntegration?: string | null; back?: AppsBack; transferId?: string | null }) {
  const router = useRouter();
  const [view, setView] = useState<View>(ALL);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const connected = connectedApps(items);
  const found = searchApps(items, query);
  const searching = query.trim().length > 0;
  const draft = searching && !found.length ? connectDraft(query) : null;
  const groups = searching ? appGroups(found, ALL).map((group) => ({ ...group, rows: found.filter((item) => item.category === group.id), more: false }))
    : view === "connected" ? [] : appGroups(items, view);

  useEffect(() => { if (focusSearch) input.current?.focus(); }, [focusSearch]);

  const ask = () => {
    if (!draft) return;
    try { window.sessionStorage.setItem(CONNECT_DRAFT_KEY, draft); } catch { /* 저장소를 못 쓰면 빈 대화로 간다 */ }
    router.push(`/plan/talk?${TALK_CONNECT_PARAM}=1`);
  };

  return <main className={`${styles.screen} ${styles.v2}`} style={appsLookVars()} data-my-apps="" data-screen-bg="white">
    <ScreenBackdrop tone="white" />
    <header className={styles.head}>
      <Link href={back.href} className={styles.circle} aria-label={back.label} data-apps-back="" data-apps-back-to={back.to}><ArrowLeft className={styles.headIcon} strokeWidth={2} aria-hidden="true" /></Link>
      <h1 className={styles.title} data-apps-title="">{APPS_TITLE}</h1>
      <button type="button" className={styles.circle} aria-label="연결 추가 — 서비스 찾기" onClick={() => input.current?.focus()} data-apps-plus=""><Plus className={styles.headIcon} strokeWidth={2} aria-hidden="true" /></button>
    </header>

    <label className={styles.search} htmlFor={inputId} data-apps-search="">
      <Search className={styles.searchIcon} strokeWidth={2} aria-hidden="true" />
      <input ref={input} id={inputId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="검색" aria-label="연결할 서비스 찾기" enterKeyHint="search" autoComplete="off" />
    </label>

    <Link href="/plan/my/privacy" className={styles.box} data-apps-secure="">
      <span className={styles.boxTile} aria-hidden="true"><Lock className={styles.boxIcon} strokeWidth={1.75} /></span>
      <span className={styles.boxText}><b data-apps-secure-title="">잠가서 보관 중이에요</b><span data-apps-secure-line="">비밀번호 없이 로그인 상태만 잠가 둬요.</span></span>
    </Link>

    {!searching && view === ALL && <div className={styles.vault} data-apps-vault="">
      <PhoneVaultLine transferId={transferId} />
      <VaultAccessLine />
    </div>}

    <div className={styles.pills} role="tablist" aria-label="분류" data-apps-pills="">
      {appPills(items).map((pill) => <button key={pill.id} type="button" role="tab" aria-selected={!searching && view === pill.id} className={styles.pill} onClick={() => { setQuery(""); setView(pill.id); }} data-apps-pill={pill.id}>{pill.label}</button>)}
    </div>

    {!searching && view === ALL && connected.length > 0 && <button type="button" className={styles.connected} onClick={() => setView("connected")} aria-label={`연결됨 ${connected.length}개 보기`} data-apps-connected="">
      <b className={styles.groupTitle}>연결됨</b>
      <span className={styles.faces} aria-hidden="true">{connected.slice(0, 5).map((item) => <AppTile key={item.key} name={item.name} kind="face" />)}</span>
      <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
    </button>}

    {!searching && view === "connected" && <section className={`${styles.group} ${styles.tiles}`} aria-labelledby="apps-connected" data-apps-group="connected">
      <h2 id="apps-connected" className={styles.groupHead}><b className={styles.groupTitle}>연결됨</b></h2>
      <div className={styles.grid} data-apps-grid="">{connected.map((item) => <AppCell key={item.key} item={item} />)}</div>
    </section>}

    {groups.map((group) => <section key={group.id} className={searching ? styles.group : `${styles.group} ${styles.tiles}`} aria-labelledby={`apps-${group.id}`} data-apps-group={group.id}>
      <h2 id={`apps-${group.id}`} className={styles.groupHead}>
        <b className={styles.groupTitle}>{group.label}</b>
        {group.more && <button type="button" className={styles.all} onClick={() => setView(group.id)} data-apps-all={group.id}>전체 보기<ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" /></button>}
      </h2>
      {searching ? group.rows.map((item) => <AppRow key={item.key} item={item} />)
        : <div className={styles.grid} data-apps-grid="">{group.rows.map((item) => <AppCell key={item.key} item={item} />)}</div>}
    </section>)}

    {!searching && view === ALL && integrations && <IntegrationsSection items={integrations.items} send={integrations.send} signLink={integrations.signLink === true} open={openIntegration} />}

    {draft && <section className={styles.group} data-apps-group="ask">
      <button type="button" className={styles.row} onClick={ask} data-apps-ask="">
        <span className={styles.tileAsk} aria-hidden="true"><Plus strokeWidth={2} /></span>
        <span className={styles.rowText}><b>‘{draft.slice(0, -CONNECT_DRAFT_TAIL.length)}’ 연결 추가</b><span>목록에 없으면 대화로 알려 주세요. 보내기 전에 고칠 수 있어요.</span></span>
      </button>
    </section>}
  </main>;
}

/** 타일 한 칸(분류 묶음 · '연결됨' 보기) — 앱 칸 + 아래 이름, 오른쪽 위에 파란 체크(연결됨) / +(연결 전). 칸 전체가 연결 상세 링크(설명은 상세의 '할 수 있는 일') */
function AppCell({ item }: { item: AppItem }) {
  return <Link className={styles.cell} href={appHref(item.key)} data-apps-row={item.key} data-apps-cell="" data-state={item.state}>
    <AppTile name={item.name} kind="row" />
    <b className={styles.cellName} data-apps-row-name="">{item.name}</b>
    {item.state === "connected" ? <span className={styles.cellDone} role="img" aria-label={DONE} data-apps-cell-done=""><Check strokeWidth={3} aria-hidden="true" /></span>
      : <Plus className={styles.cellPlus} strokeWidth={1.5} aria-hidden="true" data-apps-row-plus="" />}
  </Link>;
}

/** 앱 한 줄(찾는 중) — 앱 칸 + 이름 + 할 수 있는 일 한 줄 + 오른쪽 +(연결 전) / ›(연결됨). 누르면 연결 상세 */
function AppRow({ item }: { item: AppItem }) {
  const done = item.state === "connected";
  return <Link className={styles.row} href={appHref(item.key)} data-apps-row={item.key} data-state={item.state}>
    <AppTile name={item.name} kind="row" />
    <span className={styles.rowText}><b data-apps-row-name="">{item.name}</b><span data-apps-row-line="">{item.summary}</span></span>
    {done ? <ChevronRight className={styles.rowChevron} strokeWidth={2} aria-label={DONE} /> : <Plus className={styles.rowPlus} strokeWidth={1.5} aria-hidden="true" data-apps-row-plus="" />}
  </Link>;
}
