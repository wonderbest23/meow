"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageCircle, Search, X } from "lucide-react";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import { useBackLayer } from "../../../../lib/client/back-stack";
import { TALK_HOME } from "../../../../lib/talk/entry";
import { cleanSearchQuery, readSearchHits, searchDateLabel, talkJumpHref, talkSearchView, TALK_SEARCH, TALK_SEARCH_TEXT, type TalkSearchHit, type TalkSearchView } from "../../../../lib/talk/search";
import styles from "./search.module.css";

/*
 * 대화 찾기 화면 — 참고 앱 실측(2026-12-06 화면 003 · 004 · 005, 값은 search.module.css 머리 주석 · registry talk-search/*).
 *   회색 바탕 · 머리줄과 아래 탭 줄 없음 · 아래에 찾기 칸(흰 알약)과 닫기 원 · 위부터 결과 줄(새것 먼저).
 *   쓰는 동안 찾는다(TALK_SEARCH.debounceMs 뒤) · 앞 결과는 새 결과가 올 때까지 그대로 · 늦게 온 옛 답은 버린다.
 *   쓰기 전 · 찾는 중 · 없음 · 못 찾음은 같은 모양(가운데 돋보기 + 회색 한 줄 — talk-search/states.look 대입), 글만 다르다.
 *   결과를 누르면 그 대화를 열고 그 말까지 내려가 잠깐 강조(lib/talk/search.ts talkJumpHref → use-talk-extras.ts useTalkJump).
 * 규칙 시험: scripts/talk-search.test.ts · scripts/ui-rules.d/talk-search.mjs
 */
const STATE_TEXT: Record<Exclude<TalkSearchView, "list">, string> = { idle: TALK_SEARCH_TEXT.idle, loading: TALK_SEARCH_TEXT.loading, empty: TALK_SEARCH_TEXT.empty, failed: TALK_SEARCH_TEXT.failed };

function SearchState({ view }: { view: Exclude<TalkSearchView, "list"> }) {
  return <div className={styles.state} role="status" aria-live="polite" data-talk-search-state={view}>
    <Search aria-hidden="true" />
    <p>{STATE_TEXT[view]}</p>
  </div>;
}

function HitRow({ row, now }: { row: TalkSearchHit; now: number }) {
  const [from, to] = row.hit;
  return <li className={styles.item}>
    <Link href={talkJumpHref(row.planId, row.id)} className={styles.row} data-talk-search-hit={row.id}>
      <span className={styles.title}>{row.text.slice(0, from)}<mark className={styles.hit}>{row.text.slice(from, to)}</mark>{row.text.slice(to)}</span>
      <span className={styles.meta}><MessageCircle aria-hidden="true" /><span className={styles.place}>{row.place}</span><time className={styles.date} dateTime={row.at}>{searchDateLabel(row.at, now)}</time></span>
    </Link>
  </li>;
}

/** 들어가는 동안의 같은 틀(loading.tsx) — 쓰기 전 모양 + 아래 찾기 칸(아직 쓸 수 없음) */
export function TalkSearchShell() {
  return <main className={styles.page} data-screen-bg="gray" aria-label={TALK_SEARCH_TEXT.open} aria-busy="true">
    <ScreenBackdrop tone="gray" />
    <div className={styles.list}><SearchState view="idle" /></div>
    <div className={styles.bar}>
      <label className={styles.field}><Search aria-hidden="true" /><input className={styles.input} type="search" placeholder={TALK_SEARCH_TEXT.placeholder} aria-label={TALK_SEARCH_TEXT.field} disabled /></label>
      <span className={styles.close} aria-hidden="true"><X /></span>
    </div>
  </main>;
}

export function TalkSearch() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ results: TalkSearchHit[] | null; failed: boolean; pending: boolean }>({ results: null, failed: false, pending: false });
  const [now] = useState(() => Date.now());
  const clean = cleanSearchQuery(query);

  useEffect(() => {
    if (!clean) { setFound({ results: null, failed: false, pending: false }); return; }
    setFound((last) => ({ ...last, failed: false, pending: true }));
    const control = new AbortController();
    const timer = window.setTimeout(async () => {
      const res = await fetch(TALK_SEARCH.api, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: clean }), signal: control.signal }).catch(() => null);
      if (control.signal.aborted) return;
      const hits = res?.ok ? readSearchHits(await res.json().catch(() => null)) : null;
      if (control.signal.aborted) return;
      setFound(hits ? { results: hits, failed: false, pending: false } : { results: null, failed: true, pending: false });
    }, TALK_SEARCH.debounceMs);
    return () => { window.clearTimeout(timer); control.abort(); };
  }, [clean]);

  const view = talkSearchView({ query, pending: found.pending, failed: found.failed, results: found.results });
  const close = () => { if (window.history.length > 1) router.back(); else router.replace(TALK_HOME); };
  // 뒤로 단추(앱) · Esc = 닫기 — 같은 한 길(lib/client/back-stack.ts)
  useBackLayer(true, close);

  return <main className={styles.page} data-screen-bg="gray" aria-label={TALK_SEARCH_TEXT.open} aria-busy={view === "loading" || undefined} data-talk-search="">
    <ScreenBackdrop tone="gray" />
    <div className={styles.list} data-talk-search-view={view}>
      {view === "list" && found.results
        ? <ul className={styles.rows} aria-label={TALK_SEARCH_TEXT.list}>{found.results.map((row) => <HitRow key={row.id} row={row} now={now} />)}</ul>
        : <SearchState view={view === "list" ? "loading" : view} />}
    </div>
    <form className={styles.bar} role="search" onSubmit={(event) => { event.preventDefault(); input.current?.blur(); }}>
      <label className={styles.field}>
        <Search aria-hidden="true" />
        <input ref={input} className={styles.input} type="search" enterKeyHint="search" autoComplete="off" autoFocus maxLength={TALK_SEARCH.maxQuery} value={query} placeholder={TALK_SEARCH_TEXT.placeholder} aria-label={TALK_SEARCH_TEXT.field}
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); close(); } }} data-talk-search-input="" />
        {query && <button type="button" className={styles.clear} aria-label={TALK_SEARCH_TEXT.clear} onClick={() => { setQuery(""); input.current?.focus(); }} data-talk-search-clear=""><X aria-hidden="true" /></button>}
      </label>
      <button type="button" className={styles.close} aria-label={TALK_SEARCH_TEXT.close} onClick={close} data-talk-search-close=""><X aria-hidden="true" /></button>
    </form>
  </main>;
}
