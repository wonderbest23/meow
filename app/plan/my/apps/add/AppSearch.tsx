"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Plus, Search } from "lucide-react";
import { appHref, CONNECT_DRAFT_KEY, CONNECT_DRAFT_TAIL, connectDraft, searchApps, TALK_CONNECT_PARAM, type AddState, type AddableApp } from "../../../../../lib/connect/apps";
import { AppRow, Chevron } from "../AppParts";
import styles from "../../my.module.css";

/*
 * 연결 추가 — 검색 알약(사람 탭 실측 2-5: 46 · #EDEDED · 완전 알약) + 우리 서비스 표의 줄(사람 줄 56 · 얼굴 원 40 + 이름 + 오른쪽 상태 글 + ›).
 * 줄을 누르면 그 서비스의 연결 화면(상세 — [연결하기]는 거기서). 목록에 없으면 "'검색어' 연결 추가" 줄 하나 → 대화 입력창에 '검색어 연결하고 싶어' 초안(보내지 않는다).
 * 초안은 주소에 싣지 않고 이 기기 세션 저장소로만 건넨다(lib/talk/explore-start.ts 가 한 번만 꺼낸다).
 */
const SIDE: Record<AddState, string> = { connected: "연결됨", ready: "연결", soon: "준비 중", "each-time": "쓸 때마다 인증", blocked: "연결 불가" };

export function AppSearch({ list }: { list: ReadonlyArray<AddableApp> }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputId = useId();
  const found = searchApps(list, query);
  const draft = found.length ? null : connectDraft(query);
  const ask = () => {
    if (!draft) return;
    try { window.sessionStorage.setItem(CONNECT_DRAFT_KEY, draft); } catch { /* 저장소를 못 쓰면 빈 대화로 간다 */ }
    router.push(`/plan/talk?${TALK_CONNECT_PARAM}=1`);
  };
  return <div className={styles.apps} data-my-apps-search="">
    <label className={styles.search} htmlFor={inputId} data-my-search="">
      <Search className={styles.searchIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
      <input id={inputId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="서비스 이름으로 찾기" aria-label="연결할 서비스 찾기" enterKeyHint="search" autoComplete="off" />
    </label>
    {found.length ? <div className={`${styles.card} ${styles.rows} ${styles.appsList}`} data-my-group-rows="" data-my-apps-results="">
      {found.map((app) => <AppRow key={app.key} href={appHref(app.key)} name={app.name} side={SIDE[app.state]} data={{ "data-my-add": app.key, "data-state": app.state }} />)}
    </div> : draft ? <div className={`${styles.card} ${styles.rows} ${styles.appsList}`} data-my-group-rows="">
      <button type="button" className={styles.row} onClick={ask} data-my-apps-ask="">
        <Plus className={styles.rowIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
        <span className={styles.rowLabel} data-my-row-label="">‘{draft.slice(0, -CONNECT_DRAFT_TAIL.length)}’ 연결 추가</span>
        <Chevron />
      </button>
    </div> : null}
    <p className={styles.appsNote}>{draft ? "목록에 없는 서비스는 대화로 알려 주세요. 보내기 전에 고칠 수 있어요." : "목록에 있는 서비스만 연결할 수 있어요."}</p>
  </div>;
}
